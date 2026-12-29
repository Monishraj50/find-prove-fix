package com.demo.good;
import android.app.*; import android.content.*; import android.net.http.SslError; import android.webkit.*;
import javax.crypto.Cipher; import javax.net.ssl.*;
public class Main extends Activity {
  static final String API = "https://api.good-shop.example/v1", AGENT = "okhttp/5.1.0", ZIP = "http://schemas.android.com/apk/res/android";
  public void cart(android.view.View v) {}
  /** The mark exists only since Android 12, so the app looks at the version first. That is no mistake. */
  void later(AlarmManager alarms) { int flags = android.os.Build.VERSION.SDK_INT < 31 ? PendingIntent.FLAG_UPDATE_CURRENT : PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE; alarms.cancel(PendingIntent.getBroadcast(this, 1, new Intent(this, Main.class), flags)); }
  void web(WebView v) { v.getSettings().setAllowFileAccessFromFileURLs(false); v.getSettings().setMixedContentMode(1); WebView.setWebContentsDebuggingEnabled(false); v.setWebViewClient(new Careful()); }
  void lock(byte[] key) throws Exception { Cipher.getInstance("AES/GCM/NoPadding"); Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding"); SSLContext.getInstance("TLS"); java.security.KeyPairGenerator.getInstance("RSA").initialize(3072); java.security.MessageDigest.getInstance("SHA-256"); }
  void note(NotificationManager n) throws Exception {
    PendingIntent.getActivity(this, 0, new Intent(this, Main.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); n.notify(1, new Notification()); openFileOutput("mine.txt", MODE_PRIVATE).close();
  }
}
class Careful extends WebViewClient { @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.cancel(); } }
class OneHost implements HostnameVerifier { public boolean verify(String h, SSLSession s) { return h.equals("api.good-shop.example"); } }
class PriceView extends android.view.View { public PriceView(Context c) { super(c); } }
class Player extends Service { public android.os.IBinder onBind(Intent i) { startForeground(1, new Notification()); return null; } }
