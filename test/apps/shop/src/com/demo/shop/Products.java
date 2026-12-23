package com.demo.shop;

import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.os.*;
import android.view.*;
import android.widget.*;

public class Products extends Screen {
  static final String[] NAMES = {"Red shoes", "Blue shoes", "Hat", "Scarf", "Gloves", "Belt", "Coat", "Socks", "Shirt", "Skirt", "Jacket", "Bag", "Umbrella", "Boots", "Dress", "Tie"};

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    setTitle(R.string.products);
    ListView list = new ListView(this); list.setId(R.id.list); list.setFitsSystemWindows(true); setContentView(list);
    list.setAdapter(new ArrayAdapter<String>(this, R.layout.row, R.id.name, NAMES) {
      @Override public View getView(final int at, View old, ViewGroup parent) {
        View row = super.getView(at, old, parent);
        if (Flaws.BAD) row.setBackground(new Slow());
        row.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent(Products.this, Product.class).putExtra("name", NAMES[at])); } });
        return row;
      }
    });
  }
  /** Mistake: every row takes long to draw, so the list does not move smoothly. */
  static class Slow extends android.graphics.drawable.ColorDrawable { @Override public void draw(Canvas c) { SystemClock.sleep(12); super.draw(c); } }
}
