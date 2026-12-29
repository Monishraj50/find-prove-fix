package com.demo.shop;

import android.os.Bundle;

public class Menu extends Screen {
  @Override protected void onCreate(Bundle state) { super.onCreate(state); page(getString(R.string.menu)); text(R.id.about, getString(R.string.about)); }
}
