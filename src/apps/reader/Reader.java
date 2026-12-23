import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.graphics.Point;
import android.graphics.Rect;
import android.os.Build;
import android.view.Display;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.PrintStream;
import java.util.concurrent.TimeoutException;

/**
 * Prints what is on the screen of the phone, in the format of Android's own command "uiautomator dump". Two things are different:
 * it also reads screens that never stand still, such as maps, videos and loading circles, and on every version of Android
 * it says what is only a hint in a field and which part is drawn on top of which.
 *
 * QA Tester copies reader.dex to the phone for the time of the test and deletes it afterwards. build.sh makes it from this file.
 * Usage: app_process /system/bin Reader <ms without movement> <ms to wait for that at most>
 */
public class Reader {
  private static final StringBuilder out = new StringBuilder();
  private static final Rect screen = new Rect();

  public static void main(String[] args) throws Exception {
    PrintStream print = new PrintStream(new FileOutputStream(FileDescriptor.out), false, "UTF-8");
    try {
      Class<?> wrapper = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper"); // part of every Android
      Object shell = wrapper.getConstructor().newInstance();
      wrapper.getMethod("connect").invoke(shell);
      try { print.print(read((UiAutomation) wrapper.getMethod("getUiAutomation").invoke(shell), Long.parseLong(args[0]), Long.parseLong(args[1]))); } finally { wrapper.getMethod("disconnect").invoke(shell); }
    } catch (Throwable e) { print.println("READER FAILED: " + e + (e.getCause() == null ? "" : ", " + e.getCause())); }
    print.flush();
    System.exit(0);
  }

  private static String read(UiAutomation phone, long still, long most) throws Exception {
    AccessibilityServiceInfo info = phone.getServiceInfo();
    info.flags |= AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS | AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
    phone.setServiceInfo(info);
    boolean moving = false;
    try { phone.waitForIdle(still, most); } catch (TimeoutException e) { moving = true; }
    AccessibilityNodeInfo root = phone.getRootInActiveWindow();
    if (root == null) return "ERROR: null root node\n"; // the app does not answer
    Class<?> displays = Class.forName("android.hardware.display.DisplayManagerGlobal");
    Display display = (Display) displays.getMethod("getRealDisplay", int.class).invoke(displays.getMethod("getInstance").invoke(null), Display.DEFAULT_DISPLAY);
    Point size = new Point();
    if (Build.VERSION.SDK_INT < 30) display.getSize(size); else display.getRealSize(size); // older versions do not tell where the bars of the phone are, so they are left out
    screen.set(0, 0, size.x, size.y);
    out.append("<hierarchy rotation=\"").append(display.getRotation()).append("\" moving=\"").append(moving).append("\">");
    node(root);
    return out.append("</hierarchy>\n").toString();
  }

  private static void node(AccessibilityNodeInfo n) {
    CharSequence hint = "";
    int layer = 0;
    boolean onlyHint = false;
    try { layer = n.getDrawingOrder(); hint = n.getHintText(); onlyHint = n.isShowingHintText(); } catch (NoSuchMethodError e) { /* before Android 8 */ }
    Rect box = new Rect();
    n.getBoundsInScreen(box);
    box.intersect(screen);
    out.append("<node");
    add("text", onlyHint ? "" : n.getText()); add("hint", hint); add("content-desc", n.getContentDescription()); add("resource-id", n.getViewIdResourceName()); add("class", n.getClassName()); add("package", n.getPackageName());
    add("checkable", n.isCheckable()); add("checked", n.isChecked()); add("clickable", n.isClickable()); add("enabled", n.isEnabled()); add("scrollable", n.isScrollable()); add("password", n.isPassword()); add("selected", n.isSelected()); add("focused", n.isFocused());
    add("drawing-order", layer); add("bounds", box.toShortString());
    int parts = n.getChildCount();
    if (parts == 0) { out.append(" />"); return; }
    out.append(">");
    for (int i = 0; i < parts; i++) {
      AccessibilityNodeInfo part = n.getChild(i);
      if (part != null && part.isVisibleToUser()) node(part);
    }
    out.append("</node>");
  }

  private static void add(String name, Object value) {
    out.append(' ').append(name).append("=\"");
    String text = value == null ? "" : value.toString();
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == '&') out.append("&amp;"); else if (c == '<') out.append("&lt;"); else if (c == '>') out.append("&gt;"); else if (c == '"') out.append("&quot;"); else if (c == '\n') out.append("&#10;"); else out.append(c < ' ' ? ' ' : c);
    }
    out.append('"');
  }
}
