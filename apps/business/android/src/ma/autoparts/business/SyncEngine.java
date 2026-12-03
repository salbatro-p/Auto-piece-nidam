package ma.autoparts.business;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

final class SyncEngine {
    interface Listener {
        void progress(String kind, int count, int total);
        void finished(JSONObject metadata);
        void failed(String reason);
        default void diagnostic(String stage, String exceptionType) {}
        default void invalidated() {}
    }
    static final class SignedOut extends IOException {}
    static final class PasswordRejected extends IOException {}
    private final String origin;
    private final String cookie;
    private final char[] password;
    private final SnapshotStore store;
    private final AtomicInteger epoch;
    private final int run;
    private final Listener listener;
    private String generation;
    private JSONObject metadata;
    private String stage = "session";

    SyncEngine(String origin, String cookie, char[] password, SnapshotStore store, AtomicInteger epoch, Listener listener) {
        this.origin = origin;
        this.cookie = cookie;
        this.password = password;
        this.store = store;
        this.epoch = epoch;
        this.run = epoch.get();
        this.listener = listener;
    }
    private void check() throws IOException {
        if (epoch.get() != run || Thread.currentThread().isInterrupted()) throw new IOException("Download cancelled");
    }
    private void delay(long milliseconds) throws Exception {
        long end = System.currentTimeMillis() + milliseconds;
        while (System.currentTimeMillis() < end) { check(); Thread.sleep(Math.min(250, end - System.currentTimeMillis())); }
    }
    private HttpURLConnection open(String path) throws Exception {
        check();
        URL url = new URL(origin + path);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setRequestProperty("Cookie", cookie);
        connection.setRequestProperty("Accept", "application/json, image/webp");
        return connection;
    }
    private byte[] read(HttpURLConnection connection, int maximum) throws Exception {
        try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int length;
            while ((length = input.read(buffer)) != -1) {
                check();
                if (output.size() + length > maximum) throw new IOException("Response exceeds download limit");
                output.write(buffer, 0, length);
            }
            return output.toByteArray();
        }
    }
    private JSONObject json(String path) throws Exception {
        for (int attempt = 0; attempt < 5; attempt++) {
            HttpURLConnection connection = open(path);
            try {
                int status = connection.getResponseCode();
                if (status == 401) throw new SignedOut();
                if (status == 429 || status == 503) {
                    int seconds = 2 + attempt;
                    try { seconds = Integer.parseInt(connection.getHeaderField("Retry-After")); } catch (Exception ignored) {}
                    delay(Math.max(1, Math.min(60, seconds)) * 1000L);
                    continue;
                }
                if (status != 200) throw new IOException("Download unavailable");
                return new JSONObject(new String(read(connection, 8 * 1024 * 1024), StandardCharsets.UTF_8));
            } catch (IOException transientFailure) {
                if (transientFailure instanceof SignedOut || transientFailure instanceof javax.net.ssl.SSLHandshakeException || attempt == 4) throw transientFailure;
                delay((attempt + 1) * 500L);
            } finally { connection.disconnect(); }
        }
        throw new IOException("Download deferred");
    }
    private void verifyPassword(String csrf) throws Exception {
        HttpURLConnection connection = open("/api/auth/verify-password");
        try {
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type","application/json");
            connection.setRequestProperty("Origin",origin);
            connection.setRequestProperty("X-CSRF-Token",csrf);
            byte[] body = new JSONObject().put("password",new String(password)).toString().getBytes(StandardCharsets.UTF_8);
            try(java.io.OutputStream output=connection.getOutputStream()){output.write(body);}
            int status=connection.getResponseCode();
            if(status==401){
                String code="";
                try(java.io.InputStream input=connection.getErrorStream();java.io.ByteArrayOutputStream output=new java.io.ByteArrayOutputStream()){
                    byte[] buffer=new byte[1024];int size;
                    while((size=input.read(buffer))!=-1&&output.size()<4096)output.write(buffer,0,size);
                    code=new JSONObject(output.toString("UTF-8")).optString("code");
                }
                if(code.equals("INVALID_CREDENTIALS"))throw new PasswordRejected();
                throw new SignedOut();
            }
            if(status!=200)throw new IOException("Password verification failed");
            JSONObject verified=new JSONObject(new String(read(connection,4096),StandardCharsets.UTF_8));
            if(!verified.optBoolean("valid"))throw new IOException("Password verification failed");
        }finally{connection.disconnect();}
    }
    private int pages(String kind, String endpoint) throws Exception {
        Set<String> seen = new HashSet<>();
        int expected = -1;
        for (int page = 1; page <= 100000; page++) {
            JSONObject response = json(endpoint + "?page=" + page);
            JSONArray rows = response.getJSONArray("items");
            if (expected < 0) expected = response.getInt("total");
            JSONArray unique = new JSONArray();
            for (int index = 0; index < rows.length(); index++) {
                JSONObject item = rows.getJSONObject(index);
                if (seen.add(item.getString("id"))) unique.put(item);
            }
            check();
            store.putArray(generation, kind, page, unique);
            listener.progress(kind, seen.size(), expected);
            if (rows.length() < 30) {
                if (seen.size() != response.getInt("total")) throw new IOException("Catalogue changed during download");
                metadata.put(kind, seen.size());
                return seen.size();
            }
            delay(60);
        }
        throw new IOException("Catalogue exceeds supported download");
    }
    private void receipts() throws Exception {
        String cursor = "00000000-0000-0000-0000-000000000000";
        int sequence = 0, total = 0;
        while (sequence < 100000) {
            JSONObject page = json("/api/offline/sales?afterId=" + cursor);
            JSONArray rows = page.getJSONArray("items");
            if (rows.length() == 0) {
                if(total != page.getInt("total")) throw new IOException("Receipts changed during download");
                metadata.put("receipts", total);
                return;
            }
            String next = rows.getJSONObject(rows.length() - 1).getString("id");
            if (next.compareTo(cursor) <= 0) throw new IOException("Invalid receipt cursor");
            store.putArray(generation, "receipts", sequence++, rows);
            total += rows.length();
            cursor = next;
            listener.progress("receipts", total, page.getInt("total"));
        }
        throw new IOException("Receipts exceed supported download");
    }
    private void photographs() throws Exception {
        JSONObject expiry = new JSONObject();
        JSONObject attributions = new JSONObject();
        Set<String> seen = new HashSet<>();
        // Read staged product chunks directly while the previous complete snapshot stays active.
        int sequence = 1;
        while (true) {
            byte[] page = store.staged(generation, "products", sequence++);
            if (page == null) break;
            JSONArray products = new JSONArray(new String(page, StandardCharsets.UTF_8));
            for (int index = 0; index < products.length(); index++) {
                String id = products.getJSONObject(index).optString("mediaId");
                if (!id.matches("[a-fA-F0-9-]{36}") || !seen.add(id)) continue;
                check();
                HttpURLConnection connection = open("/api/media/" + id + "?size=thumbnail&offline=true");
                try {
                    int status = connection.getResponseCode();
                    if (status == 401) throw new SignedOut();
                    if (status != 200 || !"1".equals(connection.getHeaderField("X-AutoParts-Offline-Allowed"))) continue;
                    String until = connection.getHeaderField("X-AutoParts-Offline-Until");
                    long validUntil = until == null ? Long.MAX_VALUE : Instant.parse(until).toEpochMilli();
                    if (validUntil <= System.currentTimeMillis()) continue;
                    store.put(generation, "photo:" + id, 0, read(connection, 1024 * 1024));
                    expiry.put(id, validUntil);
                    String credit = connection.getHeaderField("X-AutoParts-Attribution");
                    if (credit != null) attributions.put(id, java.net.URLDecoder.decode(credit, "UTF-8"));
                } finally { connection.disconnect(); }
            }
        }
        metadata.put("photos", expiry);
        metadata.put("photoAttributions", attributions);
    }
    void execute() {
        try {
            JSONObject session = json("/api/me");
            JSONObject profile = session.getJSONObject("user");
            stage = "password";
            verifyPassword(session.getString("csrfToken"));
            JSONObject old = store.metadata();
            if (old != null && (!profile.getString("id").equals(old.optString("userId"))
                || !origin.equals(old.optString("origin")) || !profile.optJSONArray("permissions").toString().equals(old.optString("permissions"))
                || !profile.getJSONArray("warehouseIds").toString().equals(old.optString("warehouseIds")))) {
                store.clear();
                listener.invalidated();
            }
            metadata = new JSONObject().put("origin", origin).put("userId", profile.getString("id"))
                .put("demo",profile.optBoolean("demo"))
                .put("company", profile.getString("companyName")).put("permissions", profile.getJSONArray("permissions").toString())
                .put("warehouseIds", profile.getJSONArray("warehouseIds").toString());
            metadata.put("offlinePassword",OfflinePassword.create(password));
            generation = store.begin();
            stage = "products";
            pages("products", "/api/products");
            stage = "vehicles";
            pages("vehicles", "/api/vehicles");
            JSONArray permissions = profile.getJSONArray("permissions");
            String grants = permissions.toString();
            stage = "receipts";
            if (grants.contains("\"sell\"") || grants.contains("\"returns\"") || grants.contains("\"reports\"")) receipts();
            stage = "overview";
            JSONObject overview = json("/api/dashboard");
            store.putArray(generation, "overview", 0, new JSONArray().put(overview));
            stage = "photographs";
            photographs();
            stage = "final-session";
            JSONObject current = json("/api/me").getJSONObject("user");
            if (!current.getString("id").equals(profile.getString("id"))
                || !current.getJSONArray("permissions").toString().equals(profile.getJSONArray("permissions").toString())
                || !current.getJSONArray("warehouseIds").toString().equals(profile.getJSONArray("warehouseIds").toString())) throw new SignedOut();
            metadata.put("savedAt", Instant.now().toString());
            synchronized (store) {
                check();
                store.complete(generation, metadata);
            }
            listener.finished(metadata);
        } catch (Exception failure) {
            listener.diagnostic(stage, failure.getClass().getSimpleName());
            boolean expired = failure instanceof SignedOut && epoch.get() == run;
            if (expired) { epoch.incrementAndGet(); store.clear(); }
            listener.failed(expired ? "signIn" : failure instanceof PasswordRejected ? "wrongPassword" : "failed");
        }finally{
            java.util.Arrays.fill(password,'\0');
            store.discard(generation);
        }
    }
}
