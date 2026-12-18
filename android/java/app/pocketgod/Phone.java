package app.pocketgod;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
 * The phone itself, for agents on the computer (0.0.25), as on an iPhone (ios/app.c, "The phone itself"): what each
 * may use here besides its files, once the user lets it (the page asks first, where its settings say Ask). The page
 * asks {files: {id, op, ...}}, as for the files (Files.java hands these here); the answer goes back as pgFiles(id, ...).
 *
 *   locate {}        {lat, lon, accuracy, altitude, altitudeAccuracy, speed, course, at}: once, from GPS or the
 *                    network (Android asks the user the first time); 30 s at most
 *   sense {}         {motion: {gravity, acceleration, rotation}, heading: {magnetic, true, accuracy}, pressure: {kPa},
 *                    light: {lux}, proximity: {near}, battery: {level, state, lowPower}, storage: {free, total},
 *                    device: {model, system}, thermal, missing: [...]}: what the phone can tell within a second
 *   fetch {url, method, headers, body, save, max}  a web request made by the phone (its own Wi-Fi or mobile data, its
 *                    local network too; http allowed: usesCleartextTraffic): {status, statusText, url, headers, size,
 *                    data: the first max bytes in base64, cut}; or, with save ("Downloads/<name>"), the whole kept there
 *                    (100 MB at most): {saved, size}
 *   notify {title, text, after}  a notification, now or after that many seconds (an alarm wakes Reminder, below);
 *                    Android 13 and newer ask the user the first time
 *   open {url} or {path}  a link, to the app the phone has for it; a file in PocketGod's folder, with the phone's own
 *                    list of apps that open it (an .apk: the package installer among them), where the user picks one
 *
 * The camera and the microphone are the page's own (getUserMedia, in its sheets): PocketGod.java grants them to the
 * page's address alone, once Android lets the app have them.
 */
final class Phone {
  static final Set<String> OPS = new HashSet<String>(Arrays.asList("locate", "sense", "fetch", "notify", "open"));
  static final int ASK_PLACE = 31, ASK_NOTES = 32;
  static final long FETCH_MOST = 100L * 1024 * 1024;
  static final String CHANNEL = "agents";

  final PocketGod app;
  final Handler main = new Handler(Looper.getMainLooper());
  final ExecutorService web = Executors.newCachedThreadPool();
  String placeAsk, senseAsk;
  JSONObject noteAsk;

  Phone(PocketGod app) {
    this.app = app;
  }

  void close() {
    web.shutdownNow();
  }

  static JSONObject refused(String why) {
    return Files.refused(why);
  }

  void answer(final String id, final JSONObject o) {
    main.post(new Runnable() {
      public void run() {
        app.answer(id, o);
      }
    });
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(String id, String op, JSONObject a) {
    if ("locate".equals(op)) locate(id);
    else if ("sense".equals(op)) sense(id);
    else if ("fetch".equals(op)) fetch(id, a);
    else if ("notify".equals(op)) notify(id, a);
    else if ("open".equals(op)) open(id, a);
  }

  /* -- where the phone is ------------------------------------------------------------------------------------------ */

  static final String PLACE_OFF = "Location is off for PocketGod: let it in the phone's Settings, under Apps, PocketGod, Permissions.";
  final LocationListener heard = new LocationListener() {
    public void onLocationChanged(Location l) {
      placeFound(l);
    }

    public void onStatusChanged(String provider, int status, Bundle extras) {
    }

    public void onProviderEnabled(String provider) {
    }

    public void onProviderDisabled(String provider) {
    }
  };
  final Runnable placeLate = new Runnable() {
    public void run() {
      if (placeAsk == null) return;
      LocationManager lm = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
      lm.removeUpdates(heard);
      Location last = null;
      try {
        for (String p : lm.getProviders(true)) {
          Location l = lm.getLastKnownLocation(p);
          if (l != null && (last == null || l.getTime() > last.getTime())) last = l;
        }
      } catch (SecurityException e) {
        last = null;
      }
      if (last != null) placeFound(last);
      else placeRefused("The phone couldn't tell where it is within 30 s (indoors, or no signal?).");
    }
  };

  void locate(String id) {
    if (placeAsk != null) {
      app.answer(id, refused("The phone is already finding where it is: ask again in a moment."));
      return;
    }
    placeAsk = id;
    if (app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
        && app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
      app.requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_PLACE);
      return;                                              // (the rest once the user answers: permitted)
    }
    findPlace();
  }

  void findPlace() {
    LocationManager lm = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
    String provider = lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER
        : lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER : null;
    if (provider == null) {
      placeRefused("Location is off on this phone: turn it on in its quick settings, or Settings, Location.");
      return;
    }
    try {
      requestOnce(lm, provider);
    } catch (SecurityException e) {
      placeRefused(PLACE_OFF);
      return;
    }
    main.postDelayed(placeLate, 30000);
  }

  @SuppressWarnings("deprecation")
  void requestOnce(LocationManager lm, String provider) {
    lm.requestSingleUpdate(provider, heard, Looper.getMainLooper());
  }

  void placeFound(Location l) {
    if (placeAsk == null) return;
    main.removeCallbacks(placeLate);
    JSONObject o = Files.answer(true);
    Files.put(o, "lat", l.getLatitude());
    Files.put(o, "lon", l.getLongitude());
    Files.put(o, "accuracy", l.hasAccuracy() ? l.getAccuracy() : -1);
    Files.put(o, "altitude", l.hasAltitude() ? l.getAltitude() : JSONObject.NULL);
    Files.put(o, "altitudeAccuracy", newer(l, "getVerticalAccuracyMeters", -1));
    Files.put(o, "speed", l.hasSpeed() ? l.getSpeed() : -1);
    Files.put(o, "course", l.hasBearing() ? l.getBearing() : -1);
    Files.put(o, "at", l.getTime());
    String id = placeAsk;
    placeAsk = null;
    app.answer(id, o);
  }

  void placeRefused(String why) {
    if (placeAsk == null) return;
    main.removeCallbacks(placeLate);
    String id = placeAsk;
    placeAsk = null;
    app.answer(id, refused(why));
  }

  /* A number a newer Android gives (by its method's name), or otherwise. */
  static Object newer(Object on, String method, Object otherwise) {
    try {
      return on.getClass().getMethod(method).invoke(on);
    } catch (Exception e) {
      return otherwise;
    }
  }

  /* Android's answer to a question the app asked (PocketGod.onRequestPermissionsResult). */
  void permitted(int ask, boolean yes) {
    if (ask == ASK_PLACE) {
      if (yes) findPlace();
      else placeRefused(PLACE_OFF);
    } else if (ask == ASK_NOTES) {
      JSONObject a = noteAsk;
      if (a == null) return;
      if (yes) show(a);
      else noteRefused("Notifications are off for PocketGod: let them in the phone's Settings, under Apps, PocketGod, Notifications.");
    }
  }

  /* -- its senses ------------------------------------------------------------------------------------------------- */

  void sense(final String id) {
    if (senseAsk != null) {
      app.answer(id, refused("The phone is already reading its sensors: ask again in a moment."));
      return;
    }
    senseAsk = id;
    final SensorManager sm = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
    final int[] kinds = {Sensor.TYPE_GRAVITY, Sensor.TYPE_LINEAR_ACCELERATION, Sensor.TYPE_GYROSCOPE, Sensor.TYPE_ACCELEROMETER,
        Sensor.TYPE_MAGNETIC_FIELD, Sensor.TYPE_PRESSURE, Sensor.TYPE_LIGHT, Sensor.TYPE_PROXIMITY};
    final float[][] got = new float[kinds.length][];
    final float[] range = new float[kinds.length];
    final SensorEventListener listen = new SensorEventListener() {
      public void onSensorChanged(SensorEvent e) {
        for (int i = 0; i < kinds.length; i++) if (e.sensor.getType() == kinds[i]) got[i] = e.values.clone();
      }

      public void onAccuracyChanged(Sensor s, int accuracy) {
      }
    };
    for (int i = 0; i < kinds.length; i++) {
      Sensor s = sm.getDefaultSensor(kinds[i]);
      if (s == null) continue;
      range[i] = s.getMaximumRange();
      sm.registerListener(listen, s, SensorManager.SENSOR_DELAY_GAME);
    }
    main.postDelayed(new Runnable() {
      public void run() {
        sm.unregisterListener(listen);
        senseAsk = null;
        app.answer(id, sensed(got, range));
      }
    }, 1200);
  }

  static JSONArray three(float[] v, float scale) {
    JSONArray a = new JSONArray();
    for (int i = 0; i < 3; i++) {
      try {
        a.put((double) (v[i] * scale));
      } catch (Exception e) {
        a.put(0);
      }
    }
    return a;
  }

  JSONObject sensed(float[][] got, float[] range) {
    JSONObject o = Files.answer(true);
    JSONArray missing = new JSONArray();
    float g = SensorManager.GRAVITY_EARTH;
    if (got[0] != null || got[3] != null) {
      JSONObject m = new JSONObject();
      Files.put(m, "gravity", three(got[0] != null ? got[0] : got[3], -1 / g));   // (in g, the iPhone's sign: face up, z -1)
      if (got[1] != null) Files.put(m, "acceleration", three(got[1], 1 / g));
      if (got[2] != null) Files.put(m, "rotation", three(got[2], 1));
      Files.put(o, "motion", m);
    } else missing.put("motion");
    if ((got[0] != null || got[3] != null) && got[4] != null) {
      float[] r = new float[9], turn = new float[3];
      if (SensorManager.getRotationMatrix(r, null, got[0] != null ? got[0] : got[3], got[4])) {
        SensorManager.getOrientation(r, turn);
        JSONObject h = new JSONObject();
        Files.put(h, "magnetic", (Math.toDegrees(turn[0]) + 360) % 360);
        Files.put(h, "true", -1);
        Files.put(h, "accuracy", -1);
        Files.put(o, "heading", h);
      } else missing.put("compass");
    } else missing.put("compass");
    if (got[5] != null) {
      JSONObject p = new JSONObject();
      Files.put(p, "kPa", got[5][0] / 10.0);                // (hPa, as Android gives it)
      Files.put(o, "pressure", p);
    } else missing.put("barometer");
    if (got[6] != null) {
      JSONObject l = new JSONObject();
      Files.put(l, "lux", got[6][0]);
      Files.put(o, "light", l);
    } else missing.put("light");
    if (got[7] != null) {
      JSONObject p = new JSONObject();
      Files.put(p, "near", got[7][0] < range[7]);
      Files.put(o, "proximity", p);
    } else missing.put("proximity");
    Intent b = app.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
    JSONObject battery = new JSONObject();
    if (b != null) {
      int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
      int state = b.getIntExtra(BatteryManager.EXTRA_STATUS, 1);
      Files.put(battery, "level", level >= 0 && scale > 0 ? level / (double) scale : -1);
      Files.put(battery, "state", state == BatteryManager.BATTERY_STATUS_CHARGING ? "charging" : state == BatteryManager.BATTERY_STATUS_FULL ? "full"
          : state == BatteryManager.BATTERY_STATUS_DISCHARGING || state == BatteryManager.BATTERY_STATUS_NOT_CHARGING ? "on battery" : "unknown");
    }
    PowerManager power = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
    Files.put(battery, "lowPower", power.isPowerSaveMode());
    Files.put(o, "battery", battery);
    StatFs room = new StatFs(app.getFilesDir().getAbsolutePath());
    JSONObject s = new JSONObject();
    Files.put(s, "free", room.getAvailableBytes());
    Files.put(s, "total", room.getTotalBytes());
    Files.put(o, "storage", s);
    JSONObject d = new JSONObject();
    Files.put(d, "model", Build.MANUFACTURER + " " + Build.MODEL);
    Files.put(d, "system", "Android " + Build.VERSION.RELEASE);
    Files.put(o, "device", d);
    Object heat = newer(power, "getCurrentThermalStatus", -1);
    int h = heat instanceof Integer ? (Integer) heat : -1;
    Files.put(o, "thermal", h <= 0 ? "nominal" : h == 1 ? "fair" : h == 2 ? "fair" : h == 3 ? "serious" : "critical");
    Files.put(o, "missing", missing);
    return o;
  }

  /* -- a web request, made by the phone --------------------------------------------------------------------------- */

  void fetch(final String id, final JSONObject a) {
    final String url = a.optString("url", "").trim();
    if (!url.matches("(?i)https?://[^/\\s]+.*")) {
      app.answer(id, refused("Only http and https addresses."));
      return;
    }
    final String save = a.optString("save", "");
    web.execute(new Runnable() {
      public void run() {
        JSONObject o;
        try {
          o = fetched(url, a, save);
        } catch (Exception e) {
          o = refused("It couldn't be reached from the phone: " + e.getMessage());
        }
        answer(id, o);
      }
    });
  }

  JSONObject fetched(String url, JSONObject a, String save) throws IOException {
    File to = null;
    List<String> parts = null;
    if (!save.isEmpty()) {
      Files.Place p = Files.place(app, save, true);
      if (p.file == null) return refused(p.why);
      if (p.parts.size() < 2) return refused("Name a file in Downloads.");
      if (p.file.isDirectory()) return refused("A folder has that name there: it was left as it is.");
      to = p.file;
      parts = p.parts;
    }
    String method = a.optString("method", "GET").toUpperCase(java.util.Locale.ROOT);
    if (method.isEmpty()) method = "GET";
    if (!Arrays.asList("GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS").contains(method)) return refused(method + " isn't made from this phone.");
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(20000);
    c.setReadTimeout(60000);
    c.setInstanceFollowRedirects(true);
    c.setRequestMethod(method);
    JSONObject headers = a.optJSONObject("headers");
    if (headers != null) {
      for (Iterator<String> k = headers.keys(); k.hasNext(); ) {
        String name = k.next();
        c.setRequestProperty(name, headers.optString(name));
      }
    }
    String body = a.optString("body", "");
    if (!body.isEmpty() && !"GET".equals(method) && !"HEAD".equals(method)) {
      c.setDoOutput(true);
      OutputStream out = c.getOutputStream();
      out.write(body.getBytes(Files.UTF8));
      out.close();
    }
    int status = c.getResponseCode();
    JSONObject o = Files.answer(true);
    Files.put(o, "status", status);
    Files.put(o, "statusText", c.getResponseMessage() == null ? "" : c.getResponseMessage());
    Files.put(o, "url", c.getURL().toString());
    JSONObject head = new JSONObject();
    for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
      if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty()) Files.put(head, e.getKey(), e.getValue().get(e.getValue().size() - 1));
    }
    Files.put(o, "headers", head);
    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
    long max = a.optLong("max", 100001), total = 0;
    byte[] b = new byte[1 << 16];
    if (to != null) {
      File parent = to.getParentFile();
      if (parent != null && !parent.isDirectory()) parent.mkdirs();
      File writing = new File(parent, "." + to.getName() + ".fetching");
      FileOutputStream out = new FileOutputStream(writing);
      try {
        if (in != null) {
          for (int n; (n = in.read(b)) > 0; ) {
            total += n;
            if (total > FETCH_MOST) {
              out.close();
              writing.delete();
              return refused("Too big to keep on the phone (100 MB at most).");
            }
            out.write(b, 0, n);
          }
        }
      } finally {
        out.close();
        if (in != null) in.close();
        c.disconnect();
      }
      if (to.exists()) to.delete();
      if (!writing.renameTo(to)) {
        writing.delete();
        return refused("It came, but couldn't be kept on the phone.");
      }
      if (parent != null) Folder.changed(app, Folder.idOf(app, parent));
      Files.put(o, "saved", Files.join(parts));
      Files.put(o, "size", total);
      return o;
    }
    ByteArrayOutputStream kept = new ByteArrayOutputStream();
    try {
      if (in != null) {
        for (int n; (n = in.read(b)) > 0; ) {
          int keep = (int) Math.max(0, Math.min(n, max - kept.size()));
          kept.write(b, 0, keep);
          total += n;
          if (total > FETCH_MOST) break;
        }
      }
    } finally {
      if (in != null) in.close();
      c.disconnect();
    }
    Files.put(o, "size", total);
    Files.put(o, "data", Base64.encodeToString(kept.toByteArray(), Base64.NO_WRAP));
    Files.put(o, "cut", total > kept.size());
    return o;
  }

  /* -- a notification -------------------------------------------------------------------------------------------- */

  void notify(String id, JSONObject a) {
    if (noteAsk != null) {
      app.answer(id, refused("The phone is already showing one: ask again in a moment."));
      return;
    }
    noteAsk = a;
    Files.put(a, "id", id);
    if (Build.VERSION.SDK_INT >= 33 && app.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
      app.requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, ASK_NOTES);
      return;                                              // (the rest once the user answers: permitted)
    }
    show(a);
  }

  void noteRefused(String why) {
    JSONObject a = noteAsk;
    noteAsk = null;
    if (a != null) app.answer(a.optString("id"), refused(why));
  }

  void show(JSONObject a) {
    noteAsk = null;
    String title = a.optString("title", "PocketGod"), text = a.optString("text", "");
    long after = Math.max(0, a.optLong("after", 0));
    if (after > 0) {
      Intent i = new Intent(app, Reminder.class).putExtra("title", title).putExtra("text", text);
      int code = (int) (System.currentTimeMillis() & 0x7fffffff);
      PendingIntent later = PendingIntent.getBroadcast(app, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
      AlarmManager alarms = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
      alarms.set(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + after * 1000, later);
    } else {
      post(app, title, text);
    }
    app.answer(a.optString("id"), Files.answer(true));
  }

  /* A notification shown, in PocketGod's own channel (Android 8 and newer ask for one: made here, by name). */
  static void post(Context c, String title, String text) {
    NotificationManager notes = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    Notification.Builder b = new Notification.Builder(c);
    try {
      Class<?> channel = Class.forName("android.app.NotificationChannel");
      Object made = channel.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "From your agents", 3);
      notes.getClass().getMethod("createNotificationChannel", channel).invoke(notes, made);
      b.getClass().getMethod("setChannelId", String.class).invoke(b, CHANNEL);
    } catch (Exception e) {
      /* (an Android before 8: no channels) */
    }
    Intent open = new Intent(c, PocketGod.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    b.setSmallIcon(c.getApplicationInfo().icon).setContentTitle(title).setContentText(text).setAutoCancel(true)
        .setStyle(new Notification.BigTextStyle().bigText(text))
        .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE));
    notes.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build());
  }

  /* A notification set for later: shown when its alarm comes, whether PocketGod is open then or not. */
  public static final class Reminder extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
      post(c, i.getStringExtra("title"), i.getStringExtra("text"));
    }
  }

  /* -- something opened ------------------------------------------------------------------------------------------ */

  void open(String id, JSONObject a) {
    String link = a.optString("url", "").trim();
    if (!link.isEmpty()) {
      try {
        app.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(link)));
        app.answer(id, Files.answer(true));
      } catch (ActivityNotFoundException e) {
        app.answer(id, refused("The phone has nothing that opens it."));
      }
      return;
    }
    Files.Place p;
    try {
      p = Files.place(app, a.optString("path", ""), false);
    } catch (IOException e) {
      p = new Files.Place(null, null, false, "It couldn't be opened.");
    }
    if (p.file == null) {
      app.answer(id, refused(p.why));
      return;
    }
    if (!p.file.isFile()) {
      app.answer(id, refused("No such file."));
      return;
    }
    Uri doc = DocumentsContract.buildDocumentUri(Folder.AUTHORITY, Folder.idOf(app, p.file));
    String name = p.file.getName().toLowerCase(java.util.Locale.ROOT);
    String ext = name.lastIndexOf('.') >= 0 ? name.substring(name.lastIndexOf('.') + 1) : "";
    String type = "apk".equals(ext) ? "application/vnd.android.package-archive" : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
    if (type == null) type = "application/octet-stream";
    Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(doc, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    view.setClipData(ClipData.newRawUri(p.file.getName(), doc));
    try {
      app.startActivity(Intent.createChooser(view, "Open " + p.file.getName() + " with"));
    } catch (ActivityNotFoundException e) {
      Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, doc).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      send.setClipData(ClipData.newRawUri(p.file.getName(), doc));
      app.startActivity(Intent.createChooser(send, p.file.getName()));
    }
    JSONObject o = Files.answer(true);
    Files.put(o, "text", "The phone's list of apps is open, for " + Files.join(p.parts) + ".");
    app.answer(id, o);
  }
}
