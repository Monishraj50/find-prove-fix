package com.demo.shop;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.widget.*;
import java.util.ArrayList;
import java.util.List;

/** What all screens share. */
abstract class Screen extends Activity implements View.OnClickListener {
  private static final List<Activity> open = new ArrayList<>();
  LinearLayout box;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    if (Flaws.BAD) open.add(this); // mistake: closed screens stay in memory
  }
  /** An empty screen that scrolls, with a title. */
  void page(CharSequence title) {
    box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(32, 32, 32, 32);
    ScrollView s = new ScrollView(this); s.addView(box); s.setFitsSystemWindows(!Flaws.BAD); setContentView(s); // mistake: the title lies under the bar at the top
    TextView t = text(R.id.title, title); t.setTextSize(22);
  }
  TextView text(int id, CharSequence words) { TextView t = new TextView(this); t.setId(id); t.setText(words); t.setTextSize(18); t.setPadding(0, 16, 0, 16); box.addView(t); return t; }
  Button button(int id, int words) { Button b = new Button(this); b.setId(id); b.setText(words); b.setOnClickListener(this); box.addView(b); return b; }
  @Override public void onClick(View v) { }
}
