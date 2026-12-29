package com.demo.shop;

import android.os.Bundle;
import android.widget.CheckBox;

public class Home extends Screen {
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    page(getString(R.string.welcome, getIntent().getStringExtra("who")));
    CheckBox news = new CheckBox(this); news.setId(R.id.news); news.setText(R.string.news); news.setMinHeight(96); box.addView(news);
  }
}
