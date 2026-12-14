package android.webkit;

/*
 * Only to build against: the app is built against Android 6's classes (android-23's android.jar), which don't have this
 * one yet (Android 8 does, and the app runs on Android 10 and newer). Never put in the app: the phone's own is used.
 */
public abstract class RenderProcessGoneDetail {
  public abstract boolean didCrash();

  public abstract int rendererPriorityAtExit();
}
