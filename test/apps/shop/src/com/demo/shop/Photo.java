package com.demo.shop;

import android.os.Bundle;

public class Photo extends Screen {
  @Override protected void onCreate(Bundle state) { super.onCreate(state); page(getString(R.string.photo)); text(R.id.message, getString(getIntent().getBooleanExtra("allowed", false) ? R.string.smile : R.string.no_camera)); }
}
