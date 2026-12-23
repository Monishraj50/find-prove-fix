package com.demo.shop;

import android.os.*;
import android.view.View;
import android.widget.TextView;

public class Product extends Screen {
  private int pieces = 2;
  private TextView count, each;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    if (state != null) pieces = state.getInt("pieces");
    page(getIntent().getStringExtra("name"));
    text(R.id.price, getString(R.string.price));
    count = text(R.id.pieces, ""); each = text(R.id.message, "");
    button(R.id.more, R.string.more); button(R.id.fewer, R.string.fewer);
    if (Flaws.BAD) button(R.id.stock, R.string.stock);
    show();
  }
  private void show() { count.setText(getString(R.string.pieces, pieces)); each.setText(getString(R.string.each, 100 / pieces)); }
  @Override protected void onSaveInstanceState(Bundle state) { super.onSaveInstanceState(state); state.putInt("pieces", pieces); }
  @Override public void onClick(View v) {
    if (v.getId() == R.id.more) pieces++;
    if (v.getId() == R.id.fewer && (Flaws.BAD || pieces > 1)) pieces--; // mistake: with 0 pieces the division fails
    if (v.getId() == R.id.stock) SystemClock.sleep(30000); // mistake: the app freezes
    show();
  }
}
