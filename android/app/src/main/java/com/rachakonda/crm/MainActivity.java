package com.rachakonda.crm;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.CallLog.Calls;
import android.telephony.*;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.util.concurrent.*;
import org.json.JSONObject;

@SuppressWarnings("deprecation")
public final class MainActivity extends Activity {
    private static final Uri CRM = Uri.parse("https://crm.rachakondasolutions.com");
    private static final String LOG = Manifest.permission.READ_CALL_LOG;
    private static final String STATE = Manifest.permission.READ_PHONE_STATE;
    private static final String PREFS = "rscrm_prefs";
    private static final String KEY_CONSENTED = "call_log_consented_v2";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private TelephonyManager phone;
    private PhoneStateListener listener;
    private Attempt pending;
    private boolean resumed, allowTiming;
    private String waitingToken, waitingNumber;
    private ValueCallback<Uri[]> upload;

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && CRM.getAuthority().equals(uri.getEncodedAuthority());
    }
    private boolean dialer() {
        if (web.getUrl() == null) return false;
        Uri u = Uri.parse(web.getUrl());
        return trusted(u) && "/dialer".equals(u.getPath());
    }
    private void notice(String message) { Toast.makeText(this,message,Toast.LENGTH_LONG).show(); }
    private boolean granted(String p) { return checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED; }
    private boolean hasConsented() { return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_CONSENTED, false); }
    private void saveConsent() { getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(KEY_CONSENTED, true).apply(); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        phone = getSystemService(TelephonyManager.class);
        web = new WebView(this);
        web.setFitsSystemWindows(true);
        if (Build.VERSION.SDK_INT >= 35) web.setOnApplyWindowInsetsListener((v,insets)->{
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() |
                WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Keep RachakondaAndroid/1 & /2 for backwards checks + vc=3 for smart update banner
        s.setUserAgentString(s.getUserAgentString()+" RachakondaAndroid/1 RachakondaAndroid/2 RachakondaAndroid/vc=3");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            Uri u = Uri.parse(url);
            if (trusted(u) && "/api/v1/android/download".equals(u.getPath())) {
                downloadApkUpdate(u);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (view.getUrl()==null || !trusted(Uri.parse(view.getUrl()))) return false;
                if (upload!=null) upload.onReceiveValue(null);
                upload=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i,2); }
                catch(ActivityNotFoundException ex) { upload=null; cb.onReceiveValue(null); }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
                Uri u=r.getUrl();
                if (!r.isForMainFrame()) return !trusted(u);
                if (trusted(u)) {
                    if ("/api/v1/android/download".equals(u.getPath())) {
                        downloadApkUpdate(u);
                        return true;
                    }
                    return false;
                }
                if (!r.hasGesture()) return true;
                if ("rscrm".equals(u.getScheme()) && "dial".equals(u.getHost()) && dialer()) {
                    String number=u.getQueryParameter("number"), token=u.getQueryParameter("token");
                    if (number!=null && number.matches("(?:[+]91|91|0)?[6-9][0-9]{9}") &&
                        token!=null && token.matches("[0-9a-f-]{36}")) beginStrictCall(token,number);
                } else if ("tel".equals(u.getScheme()) && u.getSchemeSpecificPart().matches("[+]?[0-9]{8,15}")) {
                    launch(null,u.getSchemeSpecificPart());
                } else if ("https".equals(u.getScheme()) && "wa.me".equals(u.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,u)); }
                    catch(ActivityNotFoundException ex){ notice("WhatsApp link unavailable"); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon) {
                clear();
                if (!trusted(Uri.parse(url))) { view.stopLoading(); return; }
                if (Uri.parse(url).getPath().endsWith("/login")) allowTiming=false;
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest r,WebResourceError e) {
                if (r.isForMainFrame() && !isFinishing()) new AlertDialog.Builder(MainActivity.this)
                    .setMessage("CRM is offline. Check your connection.")
                    .setPositiveButton("Retry",(d,i)->web.loadUrl(CRM+"/crm/login")).show();
            }
        });
        web.loadUrl(CRM+"/crm/login");
    }

    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if (code==2 && upload!=null) {
            Uri doc=result==RESULT_OK && data!=null ? data.getData() : null;
            upload.onReceiveValue(doc!=null && "content".equals(doc.getScheme()) ? new Uri[]{doc} : null);
            upload=null;
        }
    }

    private void downloadApkUpdate(Uri u) {
        try {
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm == null) {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
                return;
            }
            DownloadManager.Request req = new DownloadManager.Request(u);
            String cookies = CookieManager.getInstance().getCookie(u.toString());
            if (cookies != null && !cookies.isEmpty()) {
                req.addRequestHeader("Cookie", cookies);
            }
            req.setMimeType("application/vnd.android.package-archive");
            req.setTitle("Rachakonda CRM Update");
            req.setDescription("Tap when finished to install the latest version");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Rachakonda-CRM-update.apk");
            dm.enqueue(req);
            notice("Downloading update… tap the notification when done to install.");
        } catch (RuntimeException ex) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
            catch (ActivityNotFoundException ignored) { notice("Unable to download update."); }
        }
    }

    // Strict company-device flow: automatic call timing only (no "Call manually" bypass).
    // Shows disclosure once before requesting Android permission.
    private void beginStrictCall(String token,String number) {
        clear();
        if (hasConsented() && granted(LOG)) {
            allowTiming = true;
            launch(token, number);
            return;
        }
        new AlertDialog.Builder(this).setTitle("Automatic Work Call Timing")
            .setMessage("Rachakonda CRM automatically records ONLY this outgoing work call's start time, end time, and connected talk duration (ringing time excluded). No call audio or personal calls are read or uploaded. Allow call-log & phone-state access to continue.")
            .setPositiveButton("Continue & Call",(d,i)->{
                if (!dialer()) return;
                saveConsent();
                allowTiming = true;
                if (granted(LOG)) { launch(token,number); return; }
                waitingToken=token; waitingNumber=number;
                requestPermissions(new String[]{LOG,STATE},1);
            })
            .setNegativeButton("Cancel",(d,i)->emitFallback(token,"CANCELLED"))
            .setOnCancelListener(d->emitFallback(token,"CANCELLED")).show();
    }

    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results) {
        super.onRequestPermissionsResult(code,names,results);
        if (code!=1 || waitingToken==null) return;
        String token=waitingToken,number=waitingNumber;
        waitingToken=null; waitingNumber=null;
        if (!dialer()) return;
        if (!granted(LOG)) {
            notice("Call-log permission is required for automatic timing. Call flagged as fallback.");
            emitFallback(token,"PERMISSION_DENIED");
            launch(null,number);
            return;
        }
        launch(token,number);
    }

    private void launch(String token,String number) {
        clear();
        if (token!=null && allowTiming && granted(LOG)) {
            final Attempt a=new Attempt(token,number,System.currentTimeMillis());
            pending=a;
            if (phone!=null && granted(STATE)) {
                listener=new PhoneStateListener(){
                    @Override public void onCallStateChanged(int state,String ignored) {
                        if (pending!=a) return;
                        a.observe(state,System.currentTimeMillis());
                        if (a.idle!=0 || a.ambiguous) {
                            stopListener();
                            if (resumed) resolveSoon(a);
                        }
                    }
                };
                try { phone.listen(listener,PhoneStateListener.LISTEN_CALL_STATE); }
                catch(RuntimeException ex) { stopListener(); }
            }
            handler.postDelayed(()->{
                if (pending==a && a.offHook==0) finishFallback(a,"NO_MATCHING_LOG");
            },120000);
            handler.postDelayed(()->{ if(pending==a) finishFallback(a,"NO_MATCHING_LOG"); },14700000);
        } else if(token!=null) {
            emitFallback(token,"PERMISSION_DENIED");
        }
        try { startActivity(new Intent(Intent.ACTION_DIAL,Uri.fromParts("tel",number,null))); }
        catch(ActivityNotFoundException ex){ clear(); if(token!=null) emitFallback(token,"NO_MATCHING_LOG"); notice("No phone app installed"); }
    }

    private void stopListener() {
        if(listener!=null) {
            try { phone.listen(listener,PhoneStateListener.LISTEN_NONE); } catch(RuntimeException ignored){}
            listener=null;
        }
    }
    private void clear() { stopListener(); pending=null; handler.removeCallbacksAndMessages(null); }
    private void finishFallback(Attempt a,String reason) { clear(); emitFallback(a.token,reason); }
    private void emitFallback(String token,String reason) {
        if (!dialer()) return;
        try {
            JSONObject data=new JSONObject().put("type","rscrm.call").put("token",token)
                .put("start",0).put("seconds",0).put("end",0).put("ringing",0)
                .put("fallbackReason",reason);
            web.postWebMessage(new WebMessage(data.toString()),CRM);
        } catch(org.json.JSONException ignored) {}
    }
    private void emit(String token,long start,long duration,long end,long ringing) {
        if (!dialer()) return;
        try {
            JSONObject data=new JSONObject().put("type","rscrm.call").put("token",token)
                .put("start",start).put("seconds",duration).put("end",end)
                .put("ringing",ringing).put("fallbackReason","");
            web.postWebMessage(new WebMessage(data.toString()),CRM);
        } catch(org.json.JSONException ignored) {}
    }
    private void resolveSoon(Attempt a) {
        handler.postDelayed(()->resolve(a,0),650);
    }
    private void resolve(Attempt a,int retry) {
        if (!resumed || pending!=a || (a.offHook!=0 && a.idle==0 && !a.ambiguous)) return;
        if (!dialer() || !granted(LOG)) { finishFallback(a,"PERMISSION_DENIED"); return; }
        if (a.ambiguous) { finishFallback(a,"INTERRUPTED"); return; }
        io.execute(()->{
            long[] row=query(a);
            handler.post(()->{
                if (pending!=a || !resumed) return;
                if (row==null && retry<3) { handler.postDelayed(()->resolve(a,retry+1),950); return; }
                if (row==null || !a.accepts(row[0],row[1],System.currentTimeMillis())) {
                    finishFallback(a,"NO_MATCHING_LOG"); return;
                }
                long end = a.matchingEnd(row[0],row[1],System.currentTimeMillis());
                long ringing = a.ringingSeconds(row[0],row[1],end);
                clear();
                emit(a.token,row[0],row[1],end,ringing);
            });
        });
    }

    private long[] query(Attempt a) {
        String local=a.number.substring(a.number.length()-10);
        String where=Calls.TYPE+"=? AND "+Calls.DATE+">=? AND "+Calls.DATE+"<=? AND "+
            Calls.NUMBER+" IN (?,?,?,?)";
        String[] args={String.valueOf(Calls.OUTGOING_TYPE),String.valueOf(a.opened-999),
            String.valueOf(a.opened+120000),local,"0"+local,"91"+local,"+91"+local};
        try(Cursor c=getContentResolver().query(Calls.CONTENT_URI,new String[]{Calls.DATE,Calls.DURATION},
                where,args,Calls.DATE+" DESC")) {
            if (c!=null && c.getCount()==1 && c.moveToFirst() && !c.isNull(1))
                return new long[]{c.getLong(0),c.getLong(1)};
        } catch(RuntimeException ignored) {}
        return null;
    }

    @Override protected void onResume() {
        super.onResume(); resumed=true;
        if(pending!=null) resolveSoon(pending);
    }
    @Override protected void onPause() { resumed=false; super.onPause(); }
    @Override public void onBackPressed() {
        if(web.canGoBack()) { clear(); web.goBack(); } else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        clear(); io.shutdownNow(); web.destroy(); super.onDestroy();
    }
}
