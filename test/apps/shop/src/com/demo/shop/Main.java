package com.demo.shop;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.os.*;
import android.util.Log;
import android.view.View;
import android.widget.*;

public class Main extends Screen {
  private static boolean started;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    if (Flaws.BAD && getSystemService(PowerManager.class).isPowerSaveMode()) throw new IllegalStateException("sync not allowed"); // mistake
    if (Flaws.BAD && !started) SystemClock.sleep(6000); // mistake: slow start
    started = true;
    show();
  }
  private void show() {
    if (getSystemService(ConnectivityManager.class).getActiveNetwork() == null) {
      if (Flaws.BAD) { setContentView(new FrameLayout(this)); return; } // mistake: nothing to see without a connection
      page(getString(R.string.app)); text(R.id.message, getString(R.string.offline)); button(R.id.again, R.string.again);
      return;
    }
    setContentView(R.layout.main);
    for (int id : new int[] {R.id.menu, R.id.login, R.id.products, R.id.buy, R.id.photo}) findViewById(id).setOnClickListener(this);
  }
  @Override public void onClick(View v) {
    int id = v.getId();
    if (id == R.id.again) show();
    else if (id == R.id.products) startActivity(new Intent(this, Products.class));
    else if (id == R.id.menu) { String[] entries = Flaws.BAD ? null : new String[1]; Log.i("Shop", "entries: " + entries.length); startActivity(new Intent(this, Menu.class)); } // mistake: null
    else if (id == R.id.buy) { Log.i("Shop", "BOUGHT"); Toast.makeText(this, R.string.thanks, Toast.LENGTH_SHORT).show(); }
    else if (id == R.id.photo) { if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) photo(true); else requestPermissions(new String[] {Manifest.permission.CAMERA}, 1); }
    else if (id == R.id.login) login(((EditText) findViewById(R.id.email)), (EditText) findViewById(R.id.password));
  }
  private void login(EditText email, EditText secret) {
    String who = email.getText().toString(), password = secret.getText().toString();
    if (Flaws.BAD) Log.d("Shop", "login with " + who + " " + password); // mistake: password in the log
    if (Flaws.BAD && who.length() > 200) throw new IndexOutOfBoundsException("length " + who.length()); // mistake
    if (who.isEmpty()) email.setError(getString(R.string.need_email));
    else if (!Flaws.BAD && !who.contains("@")) email.setError(getString(R.string.need_at));
    else if (!Flaws.BAD && !password.equals("secret1")) secret.setError(getString(R.string.wrong_password)); // the version with mistakes accepts everything
    else startActivity(new Intent(this, Home.class).putExtra("who", who));
  }
  private void photo(boolean allowed) { startActivity(new Intent(this, Photo.class).putExtra("allowed", allowed)); }
  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    boolean yes = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
    if (Flaws.BAD && !yes && results.length > 0) throw new SecurityException("camera not allowed"); // mistake
    if (results.length > 0) photo(yes);
  }
}
