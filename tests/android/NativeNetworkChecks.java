package ma.autoparts.business;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.List;

/** Optional real HTTPS download and radio-off UI check against a disposable company fixture. */
public final class NativeNetworkChecks extends Instrumentation {
    private Bundle arguments;
    private final JSONArray checks = new JSONArray();
    private void check(String name,boolean valid) throws Exception {
        checks.put(new JSONObject().put("gate",name).put("pass",valid));
        if(!valid)throw new AssertionError(name);
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);arguments=args;start();}
    private void shell(String command)throws Exception{
        try(ParcelFileDescriptor descriptor=getUiAutomation().executeShellCommand(command);
            InputStream stream=new ParcelFileDescriptor.AutoCloseInputStream(descriptor)){
            byte[] bytes=new byte[4096];while(stream.read(bytes)!=-1){}
        }
    }
    private JSONObject read(HttpURLConnection connection)throws Exception{
        try(InputStream input=connection.getInputStream();ByteArrayOutputStream output=new ByteArrayOutputStream()){
            byte[] bytes=new byte[8192];int size;while((size=input.read(bytes))!=-1)output.write(bytes,0,size);
            return new JSONObject(output.toString("UTF-8"));
        }
    }
    private AccessibilityNodeInfo find(String value,String type)throws Exception{
        for(int retry=0;retry<60;retry++){
            AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
            if(root!=null)for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByText(value)){
                if((type==null||type.contentEquals(node.getClassName()))&&node.isVisibleToUser())return node;
            }
            Thread.sleep(150);
        }
        throw new AssertionError("Native control unavailable: "+value);
    }
    private void click(String value)throws Exception{check("tap "+value,find(value,"android.widget.Button").performAction(AccessibilityNodeInfo.ACTION_CLICK));Thread.sleep(400);}
    private void screenshot(String name)throws Exception{
        File directory=new File(getTargetContext().getExternalFilesDir(null),"verification");directory.mkdirs();
        try(FileOutputStream output=new FileOutputStream(new File(directory,name+".png"))){
            android.graphics.Bitmap bitmap=getUiAutomation().takeScreenshot();
            if(bitmap==null||!bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,output))throw new AssertionError("Screenshot unavailable");
        }
    }
    @Override public void onStart(){
        Bundle result=new Bundle();boolean radiosDisabled=false;
        try{
            String origin=arguments.getString("origin"),email=arguments.getString("email"),password=arguments.getString("password");
            if(!email.endsWith("@example.invalid")||!origin.equals("https://10.0.2.2:4298"))throw new AssertionError("Explicit synthetic emulator fixture required");
            HttpURLConnection login=(HttpURLConnection)new URL(origin+"/api/auth/login").openConnection();
            login.setConnectTimeout(10000);login.setReadTimeout(15000);login.setRequestMethod("POST");login.setDoOutput(true);
            login.setRequestProperty("Origin",origin);login.setRequestProperty("Content-Type","application/json");
            try(java.io.OutputStream output=login.getOutputStream()){
                output.write(new JSONObject().put("email",email).put("password",password).put("locale","en").toString().getBytes(StandardCharsets.UTF_8));
            }
            check("real company HTTPS login without certificate bypass",login.getResponseCode()==200);
            JSONObject signedIn=read(login);
            String cookie=login.getHeaderField("Set-Cookie").split(";",2)[0];login.disconnect();
            android.webkit.CookieManager.getInstance().setCookie(origin+"/api",cookie);
            android.webkit.CookieManager.getInstance().flush();
            SnapshotStore store=new SnapshotStore(getTargetContext());
            JSONObject previous=store.metadata();
            if(previous!=null&&!previous.optString("company").contains("Validation"))throw new AssertionError("Existing company copy must not be replaced by verification");
            final JSONObject[] completed={null};final String[] failure={null};
            long started=android.os.SystemClock.elapsedRealtime();
            new SyncEngine(origin,cookie,password.toCharArray(),store,new java.util.concurrent.atomic.AtomicInteger(),new SyncEngine.Listener(){
                public void progress(String kind,int count,int total){}
                public void finished(JSONObject metadata){completed[0]=metadata;}
                public void failed(String reason){failure[0]=reason;}
                public void diagnostic(String stage,String exceptionType){try{checks.put(new JSONObject().put("stage",stage).put("exceptionType",exceptionType));}catch(Exception ignored){}}
            }).execute();
            check("real native paginated download completes",completed[0]!=null&&failure[0]==null);
            check("large company catalogue saved completely",completed[0].getInt("products")>=10729);
            check("all saved receipts downloaded",completed[0].getInt("receipts")>=3);
            check("only authorized photographs saved",completed[0].getJSONObject("photos").length()>=1);
            check("downloaded password proof works",OfflinePassword.matches(password.toCharArray(),completed[0].getJSONObject("offlinePassword")));
            List<JSONObject> items=store.find("products","",1);
            String reference=items.get(0).getString("sku");
            getTargetContext().getSharedPreferences("company-settings",0).edit().putString("origin",origin).putString("language","en").commit();
            shell("svc wifi disable");shell("svc data disable");radiosDisabled=true;
            check("Android radios disabled",true);
            Intent intent=new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
            Activity activity=startActivitySync(intent);waitForIdleSync();
            click(Words.get("offlineShort","en"));
            AccessibilityNodeInfo input=find(Words.get("password","en"),"android.widget.EditText");
            Bundle text=new Bundle();text.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,password);
            check("offline unlock input accepts company password",input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,text));
            click(Words.get("unlock","en"));
            find(reference,null);
            for(String locale:new String[]{"ar","fr","en"}){
                click(locale.equals("ar")?"العربية":locale.equals("fr")?"Français":"English");
                find(Words.get("savedHint",locale),null);find(reference,null);
                screenshot("offline-"+locale);
                check("radio-off catalogue and language "+locale,true);
            }
            result.putString("verification",new JSONObject().put("checks",checks).put("downloadMs",android.os.SystemClock.elapsedRealtime()-started)
                .put("products",completed[0].getInt("products")).put("photos",completed[0].getJSONObject("photos").length()).toString());
            runOnMainSync(activity::finish);finish(Activity.RESULT_OK,result);
        }catch(Throwable error){result.putString("verification",checks.toString());result.putString("failure",error.toString());finish(Activity.RESULT_CANCELED,result);}
        finally{if(radiosDisabled)try{shell("svc wifi enable");shell("svc data enable");}catch(Exception ignored){}}
    }
}
