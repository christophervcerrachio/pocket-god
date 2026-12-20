package android.view;

import android.content.Context;
import android.os.IBinder;
import android.os.Parcel;
import android.os.Parcelable;

/*
 * Only to build against (0.0.31: AppHost.java): the app is built against Android 6's classes (android-23's
 * android.jar), which don't have this one yet (Android 11 does; the app uses it on Android 13 and newer). Never put in
 * the app: the phone's own is used. Its methods as Android 11 has them.
 */
public class SurfaceControlViewHost {
  public SurfaceControlViewHost(Context context, Display display, IBinder hostToken) {
    throw new RuntimeException("Stub!");
  }

  public SurfacePackage getSurfacePackage() {
    throw new RuntimeException("Stub!");
  }

  public void setView(View view, int width, int height) {
    throw new RuntimeException("Stub!");
  }

  public void relayout(int width, int height) {
    throw new RuntimeException("Stub!");
  }

  public void release() {
    throw new RuntimeException("Stub!");
  }

  public static final class SurfacePackage implements Parcelable {
    public void release() {
      throw new RuntimeException("Stub!");
    }

    public int describeContents() {
      throw new RuntimeException("Stub!");
    }

    public void writeToParcel(Parcel out, int flags) {
      throw new RuntimeException("Stub!");
    }
  }
}
