package app.pocketgod;

import android.os.IBinder;
import android.os.Parcelable;
import android.view.SurfaceView;

/*
 * (0.0.31) What PocketGod's window needs to show an app's view drawn in the app's own process (Apps.Remote): Android
 * 11's SurfaceView.getHostToken (the window it is drawn into, for the SurfaceControlViewHost there: AppHost.java) and
 * SurfaceView.setChildSurfacePackage (what it draws, shown in the SurfaceView). Asked for by name, as the app is built
 * against Android 6's classes, which don't have them; used on Android 13 and newer only.
 */
final class Embed {
  private Embed() {
  }

  /* The window's token, or null (not in a window yet, or an Android without it). */
  static IBinder hostToken(SurfaceView v) {
    try {
      return (IBinder) SurfaceView.class.getMethod("getHostToken").invoke(v);
    } catch (Exception e) {
      return null;
    }
  }

  /* What the app's process draws (its SurfacePackage), shown in v: whether it could be. */
  static boolean show(SurfaceView v, Parcelable surfacePackage) {
    try {
      Class<?> kind = Class.forName("android.view.SurfaceControlViewHost$SurfacePackage");
      SurfaceView.class.getMethod("setChildSurfacePackage", kind).invoke(v, surfacePackage);
      return true;
    } catch (Exception e) {
      return false;
    }
  }
}
