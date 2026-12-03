package ma.autoparts.business;

import android.content.Context;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Read-only snapshots. No credentials, pending sales or stock mutations are persisted here. */
final class SnapshotStore extends SQLiteOpenHelper {
    private final String keyAlias;
    private final Object keyLock = new Object();
    private SecretKey cachedKey;

    SnapshotStore(Context context) {
        this(context, "company-snapshot.db", "autoparts.snapshot.v1");
    }
    SnapshotStore(Context context, String databaseName, String keyAlias) {
        super(context, databaseName, null, 1);
        this.keyAlias = keyAlias;
        setWriteAheadLoggingEnabled(true);
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE chunks (generation TEXT NOT NULL, kind TEXT NOT NULL, sequence INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY(generation,kind,sequence))");
        db.execSQL("CREATE TABLE active (id INTEGER PRIMARY KEY CHECK(id=1), generation TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int before, int after) {
        throw new IllegalStateException("Unsupported snapshot format");
    }
    private SecretKey key() throws Exception {
        synchronized (keyLock) {
            if (cachedKey != null) return cachedKey;
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if (store.containsAlias(keyAlias)) return cachedKey = (SecretKey) store.getKey(keyAlias, null);
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build());
            return cachedKey = generator.generateKey();
        }
    }
    private byte[] context(String generation, String kind, int sequence) {
        return (generation + "\n" + kind + "\n" + sequence).getBytes(StandardCharsets.UTF_8);
    }
    private byte[] encrypt(byte[] input, byte[] context) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(context);
        byte[] encrypted = cipher.doFinal(input), iv = cipher.getIV();
        byte[] packed = new byte[1 + iv.length + encrypted.length];
        packed[0] = (byte) iv.length;
        System.arraycopy(iv, 0, packed, 1, iv.length);
        System.arraycopy(encrypted, 0, packed, 1 + iv.length, encrypted.length);
        return packed;
    }
    private byte[] decrypt(byte[] packed, byte[] context) throws Exception {
        if (packed.length < 29) throw new IllegalStateException("Invalid encrypted snapshot");
        int ivLength = packed[0] & 255;
        if (ivLength != 12 || packed.length < 1 + ivLength + 16) throw new IllegalStateException("Invalid encrypted snapshot");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, packed, 1, ivLength));
        cipher.updateAAD(context);
        return cipher.doFinal(packed, 1 + ivLength, packed.length - 1 - ivLength);
    }
    synchronized String begin() {
        String current = generation();
        getWritableDatabase().delete("chunks", "generation<>?", new String[]{current});
        return UUID.randomUUID().toString();
    }
    synchronized void put(String generation, String kind, int sequence, byte[] body) throws Exception {
        ContentValues values = new ContentValues();
        values.put("generation", generation);
        values.put("kind", kind);
        values.put("sequence", sequence);
        values.put("body", encrypt(body, context(generation, kind, sequence)));
        getWritableDatabase().insertOrThrow("chunks", null, values);
    }
    synchronized void putArray(String generation, String kind, int sequence, JSONArray records) throws Exception {
        put(generation, kind, sequence, records.toString().getBytes(StandardCharsets.UTF_8));
    }
    synchronized void complete(String generation, JSONObject metadata) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            put(generation, "metadata", 0, metadata.toString().getBytes(StandardCharsets.UTF_8));
            ContentValues pointer = new ContentValues();
            pointer.put("id", 1);
            pointer.put("generation", generation);
            db.insertWithOnConflict("active", null, pointer, SQLiteDatabase.CONFLICT_REPLACE);
            db.delete("chunks", "generation<>?", new String[]{generation});
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    synchronized void discard(String pending) {
        if (pending != null && !pending.equals(generation())) getWritableDatabase().delete("chunks","generation=?",new String[]{pending});
    }
    synchronized String generation() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT generation FROM active WHERE id=1", null)) {
            return c.moveToFirst() ? c.getString(0) : "";
        }
    }
    synchronized byte[] get(String kind, int sequence) throws Exception {
        return staged(generation(), kind, sequence);
    }
    synchronized byte[] staged(String generation, String kind, int sequence) throws Exception {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT body FROM chunks WHERE generation=? AND kind=? AND sequence=?",
            new String[]{generation, kind, Integer.toString(sequence)})) {
            return c.moveToFirst() ? decrypt(c.getBlob(0), context(generation, kind, sequence)) : null;
        }
    }
    synchronized JSONObject metadata() {
        try {
            byte[] content = get("metadata", 0);
            return content == null ? null : new JSONObject(new String(content, StandardCharsets.UTF_8));
        } catch (Exception invalid) { return null; }
    }
    List<JSONObject> find(String kind, String query, int limit) throws Exception {
        String needle = normalized(query);
        List<JSONObject> matches = new ArrayList<>();
        String current;
        synchronized (this) { current = generation(); }
        try (Cursor c = getReadableDatabase().rawQuery("SELECT body,sequence FROM chunks WHERE generation=? AND kind=? ORDER BY sequence",
            new String[]{current, kind})) {
            while (c.moveToNext() && matches.size() < limit) {
                JSONArray rows = new JSONArray(new String(decrypt(c.getBlob(0), context(current, kind, c.getInt(1))), StandardCharsets.UTF_8));
                for (int index = 0; index < rows.length() && matches.size() < limit; index++) {
                    JSONObject row = rows.getJSONObject(index);
                    if (needle.isEmpty() || normalized(searchText(row, kind)).contains(needle)) matches.add(row);
                }
            }
        }
        return matches;
    }
    static String normalized(String input) {
        String text = Normalizer.normalize(input, Normalizer.Form.NFKD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
        StringBuilder result = new StringBuilder();
        for (char value : text.toCharArray()) {
            int number = Character.digit(value, 10);
            result.append(number >= 0 ? (char) ('0' + number) : value);
        }
        return result.toString();
    }
    static String searchText(JSONObject row, String kind) {
        String[] fields = kind.equals("vehicles")
            ? new String[]{"make", "model", "generation", "engine", "equipment", "market", "yearFrom", "yearTo"}
            : kind.equals("receipts") ? new String[]{"id", "reference", "lines"}
            : new String[]{"sku", "manufacturerPartNo", "oem", "barcode", "brand", "names", "descriptions", "code"};
        StringBuilder result = new StringBuilder();
        for (String field : fields) result.append(' ').append(row.opt(field));
        return result.toString();
    }
    synchronized void clear() {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try { db.delete("active", null, null); db.delete("chunks", null, null); db.setTransactionSuccessful(); }
        finally { db.endTransaction(); }
        try {
            synchronized (keyLock) {
                KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
                keys.load(null);
                keys.deleteEntry(keyAlias);
                cachedKey = null;
            }
        } catch (Exception unavailable) { throw new IllegalStateException("Snapshot key could not be cleared"); }
    }
}
