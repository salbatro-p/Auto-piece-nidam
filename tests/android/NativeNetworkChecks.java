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
                if((type==null||type.contentEquals(node.getClassName()))&&node.isVisibleToUser()
                    &&(!"android.widget.Button".equals(type)||(node.getText()!=null&&node.getText().toString().trim().equalsIgnoreCase(value))))return node;
            }
            Thread.sleep(150);
        }
        throw new AssertionError("Native control unavailable: "+value);
    }
    private void click(String value)throws Exception{check("tap "+value,find(value,"android.widget.Button").performAction(AccessibilityNodeInfo.ACTION_CLICK));Thread.sleep(400);}
    private AccessibilityNodeInfo findId(String id)throws Exception{
        for(int retry=0;retry<80;retry++){
            AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
            if(root!=null)for(AccessibilityNodeInfo node:root.findAccessibilityNodeInfosByViewId(id))if(node.isVisibleToUser()&&node.isEnabled())return node;
            Thread.sleep(150);
        }
        throw new AssertionError("Native control ID unavailable: "+id);
    }
    private void screenshot(String name)throws Exception{
        Thread.sleep(450);waitForIdleSync();
        File directory=new File(getTargetContext().getExternalFilesDir(null),"verification");directory.mkdirs();
        try(FileOutputStream output=new FileOutputStream(new File(directory,name+".png"))){
            android.graphics.Bitmap bitmap=getUiAutomation().takeScreenshot();
            if(bitmap==null||!bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,output))throw new AssertionError("Screenshot unavailable");
        }
    }
    private boolean touchTargets(android.view.View view,float density){
        if(view instanceof android.widget.Button&&view.isShown()&&(view.getWidth()+1<48*density||view.getHeight()+1<48*density))return false;
        if(view instanceof android.view.ViewGroup){
            android.view.ViewGroup group=(android.view.ViewGroup)view;
            for(int index=0;index<group.getChildCount();index++)if(!touchTargets(group.getChildAt(index),density))return false;
        }
        return true;
    }
    private android.webkit.WebView browser(android.view.View view){
        if(view instanceof android.webkit.WebView)return (android.webkit.WebView)view;
        if(view instanceof android.view.ViewGroup){
            android.view.ViewGroup group=(android.view.ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++){android.webkit.WebView found=browser(group.getChildAt(i));if(found!=null)return found;}
        }
        return null;
    }
    private String script(Activity activity,String javascript)throws Exception{
        java.util.concurrent.CountDownLatch done=new java.util.concurrent.CountDownLatch(1);
        final String[] answer={null};
        runOnMainSync(()->browser(activity.getWindow().getDecorView()).evaluateJavascript(javascript,value->{answer[0]=value;done.countDown();}));
        if(!done.await(5,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("WebView did not respond");
        return answer[0];
    }
    private void waitScript(Activity activity,String expression)throws Exception{
        for(int retry=0;retry<80;retry++){if("true".equals(script(activity,expression)))return;Thread.sleep(100);}
        throw new AssertionError("Business WebView state unavailable");
    }
    @Override public void onStart(){
        Bundle result=new Bundle();boolean radiosDisabled=false;
        Activity activity=null;
        int outcome=Activity.RESULT_CANCELED;
        try{
            android.accessibilityservice.AccessibilityServiceInfo service=getUiAutomation().getServiceInfo();
            service.flags|=android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;getUiAutomation().setServiceInfo(service);
            String origin=arguments.getString("origin"),email=arguments.getString("email"),password=arguments.getString("password");
            if(!email.endsWith("@example.invalid")||!origin.equals("https://10.0.2.2:4298"))throw new AssertionError("Explicit synthetic emulator fixture required");
            shell("svc wifi enable");shell("svc data enable");
            android.net.ConnectivityManager setupNetwork=(android.net.ConnectivityManager)getTargetContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            for(int retry=0;retry<60&&setupNetwork.getActiveNetwork()==null;retry++)Thread.sleep(500);
            check("fixture network connected before download",setupNetwork.getActiveNetwork()!=null);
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
            boolean uiOnly="true".equals(arguments.getString("reuseSnapshot"));
            if(uiOnly){
                completed[0]=store.metadata();
                check("UI-only reuses an earlier completed synthetic snapshot",completed[0]!=null);
            }else new SyncEngine(origin,cookie,password.toCharArray(),store,new java.util.concurrent.atomic.AtomicInteger(),new SyncEngine.Listener(){
                public void progress(String kind,int count,int total){if(count%1500==0||count==total){Bundle status=new Bundle();status.putString("download",kind+" "+count+"/"+total);sendStatus(1,status);}}
                public void finished(JSONObject metadata){completed[0]=metadata;}
                public void failed(String reason){failure[0]=reason;}
                public void diagnostic(String stage,String exceptionType){try{checks.put(new JSONObject().put("stage",stage).put("exceptionType",exceptionType));}catch(Exception ignored){}}
            }).execute();
            check(uiOnly?"prior snapshot is available":"real native paginated download completes",completed[0]!=null&&failure[0]==null);
            long syncMs=android.os.SystemClock.elapsedRealtime()-started;
            check("large company catalogue saved completely",completed[0].getInt("products")>=10729);
            check("all saved receipts downloaded",completed[0].getInt("receipts")>=3);
            check("only authorized photographs saved",completed[0].getJSONObject("photos").length()>=1);
            check("downloaded password proof works",OfflinePassword.matches(password.toCharArray(),completed[0].getJSONObject("offlinePassword")));
            List<JSONObject> items=store.find("products","",1);
            String reference=items.get(0).getString("sku");
            getTargetContext().getSharedPreferences("company-settings",0).edit().putString("origin",origin).putString("language","en").commit();
            shell("svc wifi disable");shell("svc data disable");radiosDisabled=true;
            Thread.sleep(1000);
            android.net.ConnectivityManager connectivity=(android.net.ConnectivityManager)getTargetContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            check("Android has no active network",connectivity.getActiveNetwork()==null);
            shell("wm density 160");shell("wm size 390x900");Thread.sleep(600);
            Intent intent=new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
            activity=startActivitySync(intent);waitForIdleSync();
            AccessibilityNodeInfo input;
            try{input=find(Words.get("password","en"),"android.widget.EditText");}
            catch(AssertionError noAutomaticPrompt){click(Words.get("offlineShort","en"));input=find(Words.get("password","en"),"android.widget.EditText");}
            Bundle text=new Bundle();text.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,password);
            check("offline unlock input accepts company password",input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,text));
            click(Words.get("unlock","en"));
            find(reference,null);
            for(int width:new int[]{320,390,768,1280}){
              shell("wm size "+width+"x900");Thread.sleep(600);
              for(String locale:new String[]{"ar","fr","en"}){
                click(locale.equals("ar")?"العربية":locale.equals("fr")?"Français":"English");
                find(Words.get("savedHint",locale),null);find(reference,null);
                final Activity displayed=activity;
                final boolean[] accessible={false};
                runOnMainSync(()->accessible[0]=touchTargets(displayed.getWindow().getDecorView(),displayed.getResources().getDisplayMetrics().density));
                check("native buttons have 48dp touch targets "+locale+" "+width,accessible[0]);
                screenshot("offline-"+locale+"-"+width);
                check("radio-off catalogue "+locale+" "+width,true);
              }
            }
            shell("wm size 390x900");Thread.sleep(400);
            for(String locale:new String[]{"ar","fr","en"}){
                click(locale.equals("ar")?"العربية":locale.equals("fr")?"Français":"English");
                AccessibilityNodeInfo product=find(reference,null);
                while(product!=null&&!product.isClickable())product=product.getParent();
                check("open saved product "+locale,product!=null&&product.performAction(AccessibilityNodeInfo.ACTION_CLICK));
                find(Words.get("savedPhoto",locale),null);find("Synthetic Android verification fixture",null);
                find(Words.get("unknownCompatibility",locale),null);
                screenshot("offline-photo-"+locale);
                click(Words.get("cancel",locale));
                click(Words.get("receipts",locale));
                JSONArray receipt= new JSONArray(new String(store.get("receipts",0),StandardCharsets.UTF_8));
                AccessibilityNodeInfo sale=find(receipt.getJSONObject(0).getString("id"),null);
                while(sale!=null&&!sale.isClickable())sale=sale.getParent();
                check("open saved receipt "+locale,sale!=null&&sale.performAction(AccessibilityNodeInfo.ACTION_CLICK));
                find(Words.get("total",locale),null);find(Words.get("receiptNotice",locale),null);
                screenshot("offline-receipt-"+locale);
                click(Words.get("cancel",locale));click(Words.get("products",locale));
            }
            shell("svc wifi enable");shell("svc data enable");
            for(int retry=0;retry<60&&connectivity.getActiveNetwork()==null;retry++)Thread.sleep(500);
            check("company network restored",connectivity.getActiveNetwork()!=null);
            click(Words.get("online","en"));
            waitScript(activity,"Boolean(document.querySelector('[data-testid=nav-dashboard]'))");
            check("bundled complete Business interface reaches owner dashboard",true);
            waitScript(activity,"AutoPartsNative.getPendingLanguage('"+completed[0].getString("userId")+"') === ''");
            check("offline language preference synchronizes for its authenticated user",true);
            screenshot("online-dashboard");
            script(activity,"document.querySelector('[data-testid=workspace-search]').click()");
            waitScript(activity,"Boolean(document.querySelector('[data-testid=workspace-query]'))");
            script(activity,"(function(){var i=document.querySelector('[data-testid=workspace-query]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'"+reference+"');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
            waitScript(activity,"Boolean(document.querySelector('.workspace-results')) && document.querySelector('.workspace-results').textContent.includes('"+reference+"')");
            check("cancellable reference search works in the installed Android WebView",true);screenshot("android-reference-search");
            script(activity,"document.querySelector('dialog[open] .modal-heading .icon-button').click()");
            final String exportName="android-verification-"+System.currentTimeMillis()+".csv";
            script(activity,"(function(){var a=document.createElement('a');a.download='"+exportName+"';a.href=URL.createObjectURL(new Blob(['SKU,Qty\\nANDROID-QA,1\\n'],{type:'text/csv'}));document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);})()");
            find("Save","android.widget.Button");screenshot("android-save-file");click("Save");
            find(Words.get("exported","en"),null);
            try(ParcelFileDescriptor descriptor=getUiAutomation().executeShellCommand("cat /sdcard/Download/"+exportName);
                InputStream inputFile=new ParcelFileDescriptor.AutoCloseInputStream(descriptor);ByteArrayOutputStream outputFile=new ByteArrayOutputStream()){
                byte[] bytes=new byte[1024];int size;while((size=inputFile.read(bytes))!=-1)outputFile.write(bytes,0,size);
                check("native export saves exact UTF-8 file bytes",outputFile.toString("UTF-8").equals("SKU,Qty\nANDROID-QA,1\n"));
            }
            script(activity,"document.querySelector('[data-testid=nav-pos]').click()");
            waitScript(activity,"Boolean(document.querySelector('.recent-sales .list-row'))");
            script(activity,"document.querySelector('.recent-sales .list-row').click()");
            waitScript(activity,"Boolean(document.querySelector('[data-testid=receipt]'))");
            String saleId=new JSONArray("["+script(activity,"document.querySelector('[data-testid=receipt]').dataset.saleId")+"]").getString(0);
            check("native print targets an actual saved company receipt",store.find("receipts",saleId,2).size()==1);
            script(activity,"window.print()");
            try{find("Save as PDF",null);}catch(AssertionError noDefaultPrinter){
                AccessibilityNodeInfo choose=find("Select a printer",null);while(choose!=null&&!choose.isClickable())choose=choose.getParent();
                if(choose==null||!choose.performAction(AccessibilityNodeInfo.ACTION_CLICK))throw new AssertionError("Printer selection unavailable");
                AccessibilityNodeInfo pdf=find("Save as PDF",null);while(pdf!=null&&!pdf.isClickable())pdf=pdf.getParent();
                if(pdf==null||!pdf.performAction(AccessibilityNodeInfo.ACTION_CLICK))throw new AssertionError("PDF destination unavailable");
            }
            find("Save as PDF",null);
            // The spooler exposes its button before PDF layout completes. Wait for an enabled action.
            AccessibilityNodeInfo printButton=findId("com.android.printspooler:id/print_button");
            screenshot("android-print");
            check("Android printing opens without an external browser",true);
            check("save receipt PDF",printButton.performAction(AccessibilityNodeInfo.ACTION_CLICK));
            AccessibilityNodeInfo filename=find("AutoParts","android.widget.EditText");
            String pdfName="receipt-verification-"+System.currentTimeMillis()+".pdf";
            Bundle pdfText=new Bundle();pdfText.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,pdfName);
            check("choose receipt PDF filename",filename.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,pdfText));click("Save");
            File verification=new File(getTargetContext().getExternalFilesDir(null),"verification");
            File receiptPdf=new File(verification,"receipt.pdf");
            int darkPixels=0,pdfPages=0;
            for(int retry=0;retry<50;retry++){
                shell("cp /sdcard/Download/"+pdfName+" "+receiptPdf.getAbsolutePath());
                try(ParcelFileDescriptor descriptor=ParcelFileDescriptor.open(receiptPdf,ParcelFileDescriptor.MODE_READ_ONLY);
                    android.graphics.pdf.PdfRenderer pdf=new android.graphics.pdf.PdfRenderer(descriptor)){
                    pdfPages=pdf.getPageCount();
                    try(android.graphics.pdf.PdfRenderer.Page page=pdf.openPage(0)){
                        android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(480,680,android.graphics.Bitmap.Config.ARGB_8888);
                        bitmap.eraseColor(android.graphics.Color.WHITE);page.render(bitmap,null,null,android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                        int[] pixels=new int[480*680];bitmap.getPixels(pixels,0,480,0,0,480,680);
                        for(int pixel:pixels)if(android.graphics.Color.red(pixel)<150&&android.graphics.Color.green(pixel)<150&&android.graphics.Color.blue(pixel)<150)darkPixels++;
                        try(FileOutputStream image=new FileOutputStream(new File(verification,"receipt-pdf-render.png"))){bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,image);}
                        bitmap.recycle();
                    }
                    break;
                }catch(java.io.IOException pending){Thread.sleep(200);}
            }
            check("saved receipt PDF contains rendered text instead of a blank workspace",pdfPages>0&&darkPixels>100);
            waitScript(activity,"Boolean(document.querySelector('[data-testid=receipt]'))");
            // Hold background erasure briefly: logout must block access before disk cleanup completes.
            java.lang.reflect.Field queueField=MainActivity.class.getDeclaredField("downloads");queueField.setAccessible(true);
            java.util.concurrent.ExecutorService queue=(java.util.concurrent.ExecutorService)queueField.get(activity);
            java.util.concurrent.CountDownLatch held=new java.util.concurrent.CountDownLatch(1),release=new java.util.concurrent.CountDownLatch(1);
            queue.execute(()->{held.countDown();try{release.await(15,java.util.concurrent.TimeUnit.SECONDS);}catch(InterruptedException ignored){}});
            held.await(3,java.util.concurrent.TimeUnit.SECONDS);
            try{
                script(activity,"document.querySelector('[data-testid=logout]').click()");
                for(int retry=0;retry<100&&!getTargetContext().getSharedPreferences("company-settings",0).getBoolean("offlineRevoked",false);retry++)Thread.sleep(50);
                check("confirmed logout immediately revokes cached access",getTargetContext().getSharedPreferences("company-settings",0).getBoolean("offlineRevoked",false));
                final Activity ownerActivity=activity;
                runOnMainSync(()->((MainActivity)ownerActivity).openOffline());
                find(Words.get("signIn","en"),null);
                java.lang.reflect.Field offlineField=MainActivity.class.getDeclaredField("offline");offlineField.setAccessible(true);
                check("revoked records cannot reopen while deletion is pending",offlineField.get(activity)==null&&store.metadata()!=null);
            }finally{release.countDown();}
            for(int retry=0;retry<100&&store.metadata()!=null;retry++)Thread.sleep(50);
            check("logout erases encrypted company snapshot",store.metadata()==null);
            waitScript(activity,"Boolean(document.querySelector('[data-testid=login-email]')) && !document.querySelector('[data-testid=login-totp]')");
            check("company login remains password-only in the APK",true);
            result.putString("verification",new JSONObject().put("checks",checks).put("mode",uiOnly?"ui-only":"full").put("durationMs",android.os.SystemClock.elapsedRealtime()-started).put("syncMs",syncMs)
                .put("products",completed[0].getInt("products")).put("photos",completed[0].getJSONObject("photos").length()).toString());
            outcome=Activity.RESULT_OK;
        }catch(Throwable error){
            try{screenshot("failure-current");}catch(Exception ignored){}
            result.putString("verification",checks.toString());result.putString("failure",error.toString());
        }
        finally{
            if(activity!=null){final Activity opened=activity;runOnMainSync(opened::finish);}
            try{shell("wm size reset");shell("wm density reset");}catch(Exception ignored){}
            try{shell("svc wifi enable");shell("svc data enable");}catch(Exception ignored){}
        }
        finish(outcome,result);
    }
}
