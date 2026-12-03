package ma.autoparts.business;

import android.app.Instrumentation;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/** Runs on an explicitly selected disposable Android emulator; uses a separate database/key. */
public final class NativeChecks extends Instrumentation {
    private final JSONArray checks = new JSONArray();
    private void check(String gate, boolean valid) throws Exception {
        checks.put(new JSONObject().put("gate",gate).put("pass",valid));
        if(!valid) throw new AssertionError(gate);
    }
    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }
    @Override public void onStart() {
        Bundle result = new Bundle();
        SnapshotStore store = new SnapshotStore(getTargetContext(),"android-verification.db","autoparts.verification.v1");
        try {
            boolean bundled = true;
            try (java.io.InputStream input = getTargetContext().getAssets().open("business/index.html")) {
                java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[8192]; int length;
                while ((length = input.read(buffer)) != -1) bytes.write(buffer, 0, length);
                String html = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                java.util.regex.Matcher refs = java.util.regex.Pattern.compile("(?:src|href)=\"(/assets/[^\"]+)\"").matcher(html);
                int files = 0;
                while (refs.find()) {
                    try (java.io.InputStream asset = getTargetContext().getAssets().open("business" + refs.group(1))) {
                        if (asset.read() < 0) bundled = false;
                    }
                    files++;
                }
                bundled = bundled && html.contains("id=\"root\"") && files >= 2;
            } catch (java.io.IOException missing) { bundled = false; }
            check("complete Business HTML and referenced JS/CSS are Android-readable without network", bundled);
            store.clear();
            String first = store.begin();
            store.putArray(first,"products",1,new JSONArray().put(new JSONObject().put("sku","original")));
            store.complete(first,new JSONObject().put("company","Verification only"));
            String incomplete = store.begin();
            store.putArray(incomplete,"products",1,new JSONArray().put(new JSONObject().put("sku","incomplete")));
            check("interrupted download preserves active copy",store.generation().equals(first)&&store.find("products","original",10).size()==1);
            store.discard(incomplete);
            check("abandoned download is removed without losing active copy",store.staged(incomplete,"products",1)==null&&store.generation().equals(first));
            String generation = store.begin();
            final int records=10729;
            for(int start=0,sequence=1;start<records;start+=30,sequence++){
                JSONArray page = new JSONArray();
                for(int i=start;i<Math.min(records,start+30);i++)page.put(new JSONObject().put("id","id-"+i)
                    .put("sku","AAA-ANDROID-QA-"+i).put("brand","Verification only")
                    .put("names",new JSONObject().put("en","Oil filter "+i).put("fr","Filtre à huile "+i).put("ar","فلتر الزيت "+i)));
                store.putArray(generation,"products",sequence,page);
            }
            store.complete(generation,new JSONObject().put("company","Verification only").put("products",records));
            check("atomic replacement removes previous complete copy",store.find("products","original",10).isEmpty());
            long start=SystemClock.elapsedRealtime();
            check("10729th record searchable after complete pagination",store.find("products","AAA-ANDROID-QA-10728",10).size()==1);
            long searchMs=SystemClock.elapsedRealtime()-start;
            check("full catalogue search under five seconds on test emulator",searchMs<5000);
            check("Arabic digit and French accent search",store.find("products","١٠٧٢٨",10).size()==1&&store.find("products","filtre a huile 10728",10).size()==1);
            byte[] blob;
            try(android.database.Cursor cursor=store.getReadableDatabase().rawQuery("SELECT body FROM chunks WHERE generation=? AND kind='products' AND sequence=1",new String[]{generation})){
                cursor.moveToFirst();blob=cursor.getBlob(0);
            }
            check("SQLite payload contains no plaintext references",!new String(blob,StandardCharsets.UTF_8).contains("AAA-ANDROID-QA"));
            java.security.KeyStore keys=java.security.KeyStore.getInstance("AndroidKeyStore");keys.load(null);
            check("snapshot AES key is nonexportable",keys.getKey("autoparts.verification.v1",null).getEncoded()==null);
            ContentValues altered = new ContentValues();altered.put("body",blob);
            store.getWritableDatabase().update("chunks",altered,"generation=? AND kind='products' AND sequence=2",new String[]{generation});
            boolean movedRejected=false;
            try{store.get("products",2);}catch(Exception expected){movedRejected=true;}
            check("authenticated encryption rejects row substitution",movedRejected);
            blob[blob.length-1]^=1;altered.put("body",blob);
            store.getWritableDatabase().update("chunks",altered,"generation=? AND kind='products' AND sequence=1",new String[]{generation});
            boolean tamperRejected=false;
            try{store.get("products",1);}catch(Exception expected){tamperRejected=true;}
            check("authenticated encryption rejects modified data",tamperRejected);
            char[] password="Disposable verification passphrase".toCharArray();
            JSONObject proof=OfflinePassword.create(password);
            check("offline password correct and incorrect",OfflinePassword.matches(password,proof)&&!OfflinePassword.matches("incorrect".toCharArray(),proof));
            check("independent salted password proofs",!proof.getString("hash").equals(OfflinePassword.create(password).getString("hash")));
            java.util.Arrays.fill(password,'\0');
            BusinessClock clock=new BusinessClock(getTargetContext());
            check("pinned Morocco clock September",clock.wallClock(Instant.parse("2026-09-19T23:30:00Z").toEpochMilli())==Instant.parse("2026-09-20T00:30:00Z").toEpochMilli());
            check("pinned Morocco clock November",clock.wallClock(Instant.parse("2026-11-11T23:30:00Z").toEpochMilli())==Instant.parse("2026-11-11T23:30:00Z").toEpochMilli());
            for(String locale:new String[]{"ar","fr","en"}){
                check("localized native text "+locale,!Words.get("savedHint",locale).isEmpty()&&!clock.format("2026-11-11T23:30:00Z",locale).isEmpty());
            }
            store.clear();
            check("clear removes active copy and encrypted records",store.metadata()==null&&store.find("products","",10).isEmpty());
            result.putString("verification",new JSONObject().put("checks",checks).put("records",records).put("searchMs",searchMs).toString());
            finish(Activity.RESULT_OK,result);
        } catch(Throwable failure){
            result.putString("verification",checks.toString());
            result.putString("failure",failure.toString());
            finish(Activity.RESULT_CANCELED,result);
        } finally {store.close();}
    }
}
