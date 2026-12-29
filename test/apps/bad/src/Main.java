package com.demo.bad;
import android.app.*; import android.content.*; import android.net.http.SslError; import android.webkit.*;
import java.security.cert.X509Certificate; import javax.crypto.Cipher; import javax.crypto.spec.*; import javax.net.ssl.*;
public class Main extends Activity {
  static final String API = "http://api.bad-shop.test/v1";
  static final String KEY = "AKIAQADEMO0000000001";
  static final String AGENT = "okhttp/4.2.1";
  void web(WebView v) {
    v.getSettings().setJavaScriptEnabled(true); v.getSettings().setAllowUniversalAccessFromFileURLs(true); v.getSettings().setMixedContentMode(0);
    WebView.setWebContentsDebuggingEnabled(true); v.addJavascriptInterface(this, "app");
    v.setWebViewClient(new Careless());
  }
  void lock(byte[] data) throws Exception {
    Cipher c = Cipher.getInstance("DES/ECB/PKCS5Padding"); c.init(1, new SecretKeySpec("geheim12".getBytes(), "DES"));
    Cipher.getInstance("AES").init(1, new SecretKeySpec("0123456789abcdef".getBytes(), "AES"), new IvParameterSpec("0000000000000000".getBytes()));
    SSLContext t = SSLContext.getInstance("TLSv1"); t.init(null, new TrustManager[] { new TrustAll() }, null); HttpsURLConnection.setDefaultHostnameVerifier(new AnyHost());
    java.security.KeyPairGenerator.getInstance("RSA").initialize(1024); java.security.MessageDigest.getInstance("MD5");
  }
  void alarm(AlarmManager a, NotificationManager n) throws Exception {
    PendingIntent p = PendingIntent.getActivity(this, 0, new Intent(this, Main.class), PendingIntent.FLAG_UPDATE_CURRENT);
    a.setExact(AlarmManager.RTC, 0L, p); n.notify(1, new Notification()); openFileOutput("open.txt", 1).close();
    android.util.Log.d("Bad", "user " + AGENT + KEY + API);
  }
}
class Careless extends WebViewClient { @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.proceed(); } }
class TrustAll implements X509TrustManager {
  public void checkClientTrusted(X509Certificate[] c, String s) {} public void checkServerTrusted(X509Certificate[] c, String s) {} public X509Certificate[] getAcceptedIssuers() { return null; }
}
class AnyHost implements HostnameVerifier { public boolean verify(String h, SSLSession s) { return true; } }
class Share extends Activity {}
class Finder extends Service { public android.os.IBinder onBind(Intent i) { return null; } }
class Player extends Service { public android.os.IBinder onBind(Intent i) { startForeground(1, new Notification()); return null; } }
class Data extends ContentProvider {
  public boolean onCreate() { return true; } public android.database.Cursor query(android.net.Uri u, String[] a, String b, String[] c, String d) { return null; } public String getType(android.net.Uri u) { return null; }
  public android.net.Uri insert(android.net.Uri u, ContentValues v) { return null; } public int delete(android.net.Uri u, String s, String[] a) { return 0; } public int update(android.net.Uri u, ContentValues v, String s, String[] a) { return 0; }
}
