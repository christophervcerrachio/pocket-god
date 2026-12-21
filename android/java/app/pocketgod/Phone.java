package app.pocketgod;

import android.Manifest;
import android.app.ActivityManager;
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
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.wifi.SupplicantState;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.telephony.TelephonyManager;
import android.util.Base64;
import android.util.SparseArray;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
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
 *                    steps: {steps, since} (0.0.26: the step counter, since the phone started; Android asks the user
 *                    about physical activity the first time), memory: {total, free}, device: {model, system}, thermal,
 *                    missing: [...]}: what the phone can tell within a second
 *   network {}       (0.0.26) {interfaces: [{name, kind, up, addresses: [{address, prefix}]}], active: {kind,
 *                    interface, metered, down, up (kbit/s), dns}, wifi: {ssid, bssid, rssi, frequency, speed} or {why},
 *                    mobile: {operator, country, kinds}, nearby: [{ssid, bssid, rssi, frequency, security, age}] or
 *                    nearbyWhy}: the Wi-Fi's name and the networks around only with Location allowed (Android's rule)
 *   bluetooth {seconds}  (0.0.26) {devices: [{id, name, rssi, tx, services, maker, connectable}], why}: the Bluetooth
 *                    Low Energy devices heard in that many seconds (1 to 30); Android asks about nearby devices (Android
 *                    12 and newer) and Location the first time, and hears them only with Location on
 *   nfc {why}        (0.0.26) {kind, id, techs, records: [{type, uri | text | data}]}: the first tag held to the phone
 *                    within a minute (a note on the screen says so)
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
  static final Set<String> OPS = new HashSet<String>(Arrays.asList("locate", "sense", "network", "bluetooth", "nfc", "fetch",
      "notify", "open", "crashes", "traffic"));
  static final int ASK_PLACE = 31, ASK_NOTES = 32, ASK_STEPS = 33, ASK_BLE = 34, ASK_VPN = 35;
  static final String STEPS = "android.permission.ACTIVITY_RECOGNITION", BLE_SCAN = "android.permission.BLUETOOTH_SCAN";
  static final long FETCH_MOST = 100L * 1024 * 1024;
  static final String CHANNEL = "agents";

  final PocketGod app;
  final Handler main = new Handler(Looper.getMainLooper());
  final ExecutorService web = Executors.newCachedThreadPool();
  String placeAsk, senseAsk, netAsk, bleAsk, nfcAsk;
  JSONObject noteAsk;
  boolean stepsAsked;
  int bleFor;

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
    else if ("network".equals(op)) network(id);
    else if ("bluetooth".equals(op)) bluetooth(id, a);
    else if ("nfc".equals(op)) nfc(id, a);
    else if ("fetch".equals(op)) fetch(id, a);
    else if ("notify".equals(op)) notify(id, a);
    else if ("open".equals(op)) open(id, a);
    else if ("crashes".equals(op)) crashes(id, a);
    else if ("traffic".equals(op)) traffic(id, a);
  }

  /* -- (0.0.36) which app looks up which name ------------------------------------------------------------------------
     Through PocketGod's VPN on the phone (Lookups.java): Android asks the user once to allow it, and runs one VPN at a
     time, so while another is on (Tailscale, say) PocketGod says so and waits rather than turning it off. Watched from
     the first ask until 10 minutes after the last. {how: 'lookups', since, watching, flows: [{app, id, proto: 'dns',
     host, addresses, count, first, last}]}, as an iPhone gives its connections (ios/app.c, traffic). */
  String trafficAsk;
  int trafficFor;
  long trafficAsked;
  final Runnable trafficIdle = new Runnable() {
    public void run() {
      if (System.currentTimeMillis() - trafficAsked >= 590000) Lookups.stopNow();
    }
  };

  void traffic(String id, JSONObject a) {
    if (trafficAsk != null) {
      app.answer(id, refused("The phone is already reading its lookups: ask again in a moment."));
      return;
    }
    trafficFor = Math.max(0, Math.min(30, a.optInt("seconds", 0)));
    trafficAsked = System.currentTimeMillis();
    main.removeCallbacks(trafficIdle);
    main.postDelayed(trafficIdle, 600000);
    if (Lookups.running != null) {
      trafficAsk = id;
      main.postDelayed(new Runnable() { public void run() { trafficDone(); } }, Math.max(300, trafficFor * 1000L));
      return;
    }
    if (otherVpn()) {
      app.answer(id, refused("Another VPN is on (Tailscale, say). Android runs one at a time: turn it off to see which app looks up what."));
      return;
    }
    trafficAsk = id;
    Intent consent = Lookups.consent(app);
    if (consent != null) {
      app.startActivityForResult(consent, ASK_VPN);
      return;                                              // (the rest once the user answers: vpnAnswered)
    }
    startLookups();
  }

  /* Another app's VPN, on now: a network of the VPN kind that isn't PocketGod's. */
  boolean otherVpn() {
    try {
      ConnectivityManager cm = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
      for (Network n : cm.getAllNetworks()) {
        NetworkCapabilities c = cm.getNetworkCapabilities(n);
        if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
      }
    } catch (Exception e) { /* (none seen) */ }
    return false;
  }

  /* Android's answer to its VPN question (PocketGod.onActivityResult). */
  void vpnAnswered(boolean yes) {
    if (trafficAsk == null) return;
    if (!yes) {
      String id = trafficAsk;
      trafficAsk = null;
      app.answer(id, refused("Not allowed: PocketGod sees which app looks up what through a VPN on the phone, which Android asks you about once."));
      return;
    }
    startLookups();
  }

  void startLookups() {
    Lookups.why = "";
    app.startService(new Intent(app, Lookups.class));
    final long until = System.currentTimeMillis() + 4000;
    main.postDelayed(new Runnable() {
      public void run() {
        if (Lookups.running == null && Lookups.why.isEmpty() && System.currentTimeMillis() < until) { main.postDelayed(this, 150); return; }
        if (Lookups.running == null) {
          String id = trafficAsk;
          trafficAsk = null;
          if (id != null) app.answer(id, refused(Lookups.why.isEmpty() ? "Android didn't start PocketGod's VPN." : Lookups.why));
          return;
        }
        main.postDelayed(new Runnable() { public void run() { trafficDone(); } }, Math.max(1500, trafficFor * 1000L));
      }
    }, 150);
  }

  void trafficDone() {
    String id = trafficAsk;
    trafficAsk = null;
    if (id == null) return;
    JSONObject o = Files.answer(true);
    Files.put(o, "how", "lookups");
    Files.put(o, "since", Lookups.since);
    Files.put(o, "watching", Lookups.running != null);
    JSONArray list = new JSONArray();
    for (Lookups.Flow f : Lookups.snapshot()) {
      if (list.length() >= 300) break;
      JSONObject x = new JSONObject();
      Files.put(x, "app", f.app);
      Files.put(x, "id", f.id);
      Files.put(x, "proto", "dns");
      Files.put(x, "host", f.host);
      JSONArray ad = new JSONArray();
      for (String s : f.addresses) ad.put(s);
      Files.put(x, "addresses", ad);
      Files.put(x, "count", f.count);
      Files.put(x, "first", f.first);
      Files.put(x, "last", f.last);
      list.put(x);
    }
    Files.put(o, "flows", list);
    if (!Lookups.why.isEmpty()) Files.put(o, "note", Lookups.why);
    app.answer(id, o);
  }

  /* -- (0.0.28) the phone's crash reports, for agents ------------------------------------------------------------------
     Android keeps every app's crashes in its log's crash buffer, which an app reads only with READ_LOGS: a permission a
     computer grants it, once, over USB (adb shell pm grant app.pocketgod android.permission.READ_LOGS; the repo page's
     Android steps). With no name: each crash, newest first ({name, app, at, size}); with a name, its text. */
  static final String READ_LOGS = "android.permission.READ_LOGS";
  static final String CRASH_NONE = "PocketGod may not read the phone's crash reports yet: a computer grants it once, over USB, "
      + "with adb shell pm grant app.pocketgod android.permission.READ_LOGS (the repo page's Android steps).";

  void crashes(final String id, final JSONObject a) {
    if (app.checkSelfPermission(READ_LOGS) != PackageManager.PERMISSION_GRANTED) {
      answer(id, refused(CRASH_NONE));
      return;
    }
    web.execute(new Runnable() {
      public void run() {
        try {
          Process p = new ProcessBuilder("logcat", "-d", "-b", "crash", "-v", "year").redirectErrorStream(true).start();
          java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(p.getInputStream(), "UTF-8"));
          java.util.List<StringBuilder> texts = new java.util.ArrayList<StringBuilder>();
          java.util.List<String> heads = new java.util.ArrayList<String>(), apps = new java.util.ArrayList<String>();
          String line, lastPid = null;
          while ((line = in.readLine()) != null) {
            if (line.startsWith("---------")) continue;
            String[] f = line.trim().split("\\s+", 7);
            String pid = f.length > 3 ? f[2] : "";
            if (line.contains("FATAL EXCEPTION") || line.contains("*** *** ***") || !pid.equals(lastPid) && texts.isEmpty()) {
              texts.add(new StringBuilder());
              heads.add(f.length > 1 ? f[0] + " " + f[1] : "");
              apps.add("");
            }
            if (texts.isEmpty()) continue;
            lastPid = pid;
            int at = line.indexOf("Process: ");
            if (at >= 0 && apps.get(apps.size() - 1).isEmpty()) apps.set(apps.size() - 1, line.substring(at + 9).split(",")[0].trim());
            at = line.indexOf(">>> ");
            if (at >= 0 && apps.get(apps.size() - 1).isEmpty()) apps.set(apps.size() - 1, line.substring(at + 4).split(" ")[0].trim());
            texts.get(texts.size() - 1).append(line).append('\n');
          }
          p.waitFor();
          String name = a.optString("name", ""), only = a.optString("app", "").toLowerCase(java.util.Locale.ROOT);
          JSONArray list = new JSONArray();
          for (int i = texts.size() - 1; i >= 0; i--) {
            String n = "crash-" + (i + 1) + "-" + (apps.get(i).isEmpty() ? "app" : apps.get(i)) + ".txt";
            String text = texts.get(i).toString();
            if (!name.isEmpty()) {
              if (!n.equals(name)) continue;
              JSONObject o = new JSONObject();
              Files.put(o, "ok", true);
              Files.put(o, "name", n);
              Files.put(o, "text", text.length() > 200000 ? text.substring(0, 200000) : text);
              Files.put(o, "cut", text.length() > 200000);
              answer(id, o);
              return;
            }
            if (!only.isEmpty() && !n.toLowerCase(java.util.Locale.ROOT).contains(only)) continue;
            JSONObject x = new JSONObject();
            Files.put(x, "name", n);
            Files.put(x, "app", apps.get(i));
            Files.put(x, "size", text.length());
            Files.put(x, "at", whenOf(heads.get(i)));
            list.put(x);
          }
          if (!name.isEmpty()) {
            answer(id, refused("No such report: crashes lists them."));
            return;
          }
          JSONObject o = new JSONObject();
          Files.put(o, "ok", true);
          Files.put(o, "entries", list);
          answer(id, o);
        } catch (Exception e) {
          answer(id, refused("The phone's crash reports couldn't be read: " + e.getMessage()));
        }
      }
    });
  }

  /* A log line's "2026-12-18 12:20:05.123" as milliseconds, or 0. */
  static long whenOf(String head) {
    try {
      java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", java.util.Locale.ROOT);
      return f.parse(head).getTime();
    } catch (Exception e) {
      return 0;
    }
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
    } else if (ask == ASK_BLE) {
      if (bleAsk == null) return;
      if (has(bleNeeds())) scan();
      else bleRefused(BLE_OFF);
    }                                                      // (ASK_STEPS: the next reading has them)
  }

  boolean has(String[] permissions) {
    for (String p : permissions) if (app.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
    return true;
  }

  /* -- its senses ------------------------------------------------------------------------------------------------- */

  void sense(final String id) {
    if (senseAsk != null) {
      app.answer(id, refused("The phone is already reading its sensors: ask again in a moment."));
      return;
    }
    senseAsk = id;
    final SensorManager sm = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
    final JSONArray missing = new JSONArray();
    // (0.0.26) Steps: the step counter, once Android lets the app count them (it asks the user once).
    boolean counting = app.checkSelfPermission(STEPS) == PackageManager.PERMISSION_GRANTED;
    if (!counting) {
      if (!stepsAsked) {
        stepsAsked = true;
        app.requestPermissions(new String[] {STEPS}, ASK_STEPS);
        missing.put("steps (the phone is asking about physical activity now: answer it, then ask again)");
      } else missing.put("steps (let PocketGod use Physical activity in the phone's Settings, under Apps, PocketGod, Permissions)");
    }
    final int[] kinds = {Sensor.TYPE_GRAVITY, Sensor.TYPE_LINEAR_ACCELERATION, Sensor.TYPE_GYROSCOPE, Sensor.TYPE_ACCELEROMETER,
        Sensor.TYPE_MAGNETIC_FIELD, Sensor.TYPE_PRESSURE, Sensor.TYPE_LIGHT, Sensor.TYPE_PROXIMITY, counting ? Sensor.TYPE_STEP_COUNTER : -1};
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
      if (kinds[i] < 0) continue;
      Sensor s = sm.getDefaultSensor(kinds[i]);
      if (s == null) continue;
      range[i] = s.getMaximumRange();
      sm.registerListener(listen, s, SensorManager.SENSOR_DELAY_GAME);
    }
    main.postDelayed(new Runnable() {
      public void run() {
        sm.unregisterListener(listen);
        senseAsk = null;
        app.answer(id, sensed(got, range, missing));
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

  JSONObject sensed(float[][] got, float[] range, JSONArray missing) {
    JSONObject o = Files.answer(true);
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
    if (got[8] != null) {
      JSONObject st = new JSONObject();
      long since = stepsSinceMidnight(app, (long) got[8][0]);
      Files.put(st, "steps", since >= 0 ? since : (long) got[8][0]);
      Files.put(st, "since", since >= 0 ? "midnight" : "PocketGod first counted them today");
      Files.put(o, "steps", st);
      atMidnight(app);
    } else if (app.checkSelfPermission(STEPS) == PackageManager.PERMISSION_GRANTED) missing.put("steps (no step counter heard)");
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
    ActivityManager am = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
    ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
    am.getMemoryInfo(mi);
    JSONObject mem = new JSONObject();
    Files.put(mem, "total", mi.totalMem);
    Files.put(mem, "free", mi.availMem);
    Runtime rt = Runtime.getRuntime();
    Files.put(mem, "app", rt.maxMemory() - (rt.totalMemory() - rt.freeMemory()));   // (0.0.27: what PocketGod may still use, as on an iPhone)
    Files.put(o, "memory", mem);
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

  /* -- (0.0.26) its network ---------------------------------------------------------------------------------------- */

  static final String WIFI_WHY = "Android shows an app the Wi-Fi's name and the networks around it only with Location allowed for it "
      + "and on (phone_location asks)";

  boolean seesWifi() {
    LocationManager lm = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
    Object on = newer(lm, "isLocationEnabled", true);
    return app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        && !Boolean.FALSE.equals(on);
  }

  void network(final String id) {
    final Object token = id;
    if (netAsk != null) {
      app.answer(id, refused("The phone is already reading its network: ask again in a moment."));
      return;
    }
    netAsk = id;
    final WifiManager wm = (WifiManager) app.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wm == null || !wm.isWifiEnabled() || !seesWifi()) {
      networkDone(wm);
      return;
    }
    // A fresh look around (Android allows a few a minute: otherwise its last one), then the answer.
    final BroadcastReceiver scanned = new BroadcastReceiver() {
      public void onReceive(Context c, Intent i) {
        main.removeCallbacksAndMessages(token);
        try {
          app.unregisterReceiver(this);
        } catch (Exception e) {
          // (already)
        }
        networkDone(wm);
      }
    };
    app.registerReceiver(scanned, new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION));
    if (!startScan(wm)) {
      app.unregisterReceiver(scanned);
      networkDone(wm);
      return;
    }
    main.postAtTime(new Runnable() {
      public void run() {
        try {
          app.unregisterReceiver(scanned);
        } catch (Exception e) {
          // (already)
        }
        networkDone(wm);
      }
    }, token, SystemClock.uptimeMillis() + 5000);
  }

  @SuppressWarnings("deprecation")
  static boolean startScan(WifiManager wm) {
    try {
      return wm.startScan();
    } catch (Exception e) {
      return false;
    }
  }

  void networkDone(final WifiManager wm) {
    final String id = netAsk;
    if (id == null) return;
    netAsk = null;
    web.execute(new Runnable() {
      public void run() {
        JSONObject o;
        try {
          o = networkRead(wm);
        } catch (Exception e) {
          o = refused("The phone's network couldn't be read: " + e.getMessage());
        }
        answer(id, o);
      }
    });
  }

  static String kindOf(String name) {
    if (name.startsWith("wlan")) return "Wi-Fi";
    if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("seth") || name.startsWith("v4-rmnet")) return "mobile data";
    if (name.startsWith("tun") || name.startsWith("ipsec")) return "VPN";
    if (name.startsWith("swlan") || name.startsWith("ap") || name.startsWith("softap")) return "hotspot";
    if (name.startsWith("p2p")) return "Wi-Fi Direct";
    if (name.startsWith("eth") || name.startsWith("usb") || name.startsWith("rndis")) return "wired or USB";
    if (name.startsWith("bt-pan")) return "Bluetooth";
    return null;
  }

  static String address(InetAddress a) {
    String s = a.getHostAddress();
    int scope = s.indexOf('%');
    return scope >= 0 ? s.substring(0, scope) : s;
  }

  @SuppressWarnings("deprecation")
  JSONObject networkRead(WifiManager wm) throws Exception {
    JSONObject o = Files.answer(true);
    JSONArray list = new JSONArray(), missing = new JSONArray();
    try {
      for (NetworkInterface f : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (f.isLoopback() || f.getInterfaceAddresses().isEmpty()) continue;
        JSONObject e = new JSONObject();
        Files.put(e, "name", f.getName());
        String kind = kindOf(f.getName());
        if (kind != null) Files.put(e, "kind", kind);
        Files.put(e, "up", f.isUp());
        JSONArray as = new JSONArray();
        for (InterfaceAddress ia : f.getInterfaceAddresses()) {
          if (ia.getAddress() == null) continue;
          JSONObject x = new JSONObject();
          Files.put(x, "address", address(ia.getAddress()));
          Files.put(x, "prefix", (int) ia.getNetworkPrefixLength());
          as.put(x);
        }
        Files.put(e, "addresses", as);
        list.put(e);
      }
    } catch (Exception e) {
      missing.put("its connections");
    }
    Files.put(o, "interfaces", list);
    ConnectivityManager cm = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
    Network n = cm == null ? null : cm.getActiveNetwork();
    NetworkCapabilities nc = n == null ? null : cm.getNetworkCapabilities(n);
    if (nc != null) {
      JSONObject act = new JSONObject();
      String kind = nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ? "VPN" : nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "Wi-Fi"
          : nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile data" : nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ? "wired"
          : nc.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) ? "Bluetooth" : "other";
      Files.put(act, "kind", kind);
      LinkProperties lp = cm.getLinkProperties(n);
      if (lp != null && lp.getInterfaceName() != null) Files.put(act, "interface", lp.getInterfaceName());
      Files.put(act, "metered", !nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED));
      if (lp != null) {
        JSONArray dns = new JSONArray();
        for (InetAddress d : lp.getDnsServers()) dns.put(address(d));
        Files.put(act, "dns", dns);
      }
      Files.put(o, "active", act);
    }
    boolean sees = seesWifi();
    JSONObject wifi = new JSONObject();
    if (wm == null) Files.put(wifi, "why", "This phone has no Wi-Fi.");
    else if (!wm.isWifiEnabled()) Files.put(wifi, "why", "Wi-Fi is off on the phone.");
    else {
      WifiInfo w = wm.getConnectionInfo();
      if (w == null || w.getSupplicantState() != SupplicantState.COMPLETED) Files.put(wifi, "why", "The phone isn't on a Wi-Fi network.");
      else {
        String ssid = w.getSSID();
        if (ssid != null && ssid.length() > 1 && ssid.startsWith("\"") && ssid.endsWith("\"")) ssid = ssid.substring(1, ssid.length() - 1);
        if (ssid != null && !ssid.isEmpty() && !"<unknown ssid>".equals(ssid)) Files.put(wifi, "ssid", ssid);
        String bssid = w.getBSSID();
        if (bssid != null && !"02:00:00:00:00:00".equals(bssid)) Files.put(wifi, "bssid", bssid);
        Files.put(wifi, "rssi", w.getRssi());
        Files.put(wifi, "frequency", w.getFrequency());
        if (!wifi.has("ssid") && !sees) Files.put(wifi, "why", WIFI_WHY);
      }
    }
    Files.put(o, "wifi", wifi);
    TelephonyManager tm = (TelephonyManager) app.getSystemService(Context.TELEPHONY_SERVICE);
    if (tm != null && tm.getSimState() == TelephonyManager.SIM_STATE_READY) {
      JSONObject m = new JSONObject();
      String op = tm.getNetworkOperatorName();
      if (op != null && !op.isEmpty()) Files.put(m, "operator", op);
      String country = tm.getNetworkCountryIso();
      if (country != null && !country.isEmpty()) Files.put(m, "country", country);
      Object type = newer(tm, "getDataNetworkType", null);     // (Android 11 and newer: only with the phone's own permission)
      String radio = type instanceof Integer ? radio((Integer) type) : null;
      JSONArray kinds = new JSONArray();
      if (radio != null) kinds.put(radio);
      Files.put(m, "kinds", kinds);
      Files.put(o, "mobile", m);
    }
    if (wm != null && wm.isWifiEnabled() && sees) {
      Map<String, JSONObject> byBssid = new LinkedHashMap<String, JSONObject>();
      for (android.net.wifi.ScanResult r : wm.getScanResults()) {
        JSONObject x = new JSONObject();
        Files.put(x, "ssid", r.SSID == null ? "" : r.SSID);
        Files.put(x, "bssid", r.BSSID);
        Files.put(x, "rssi", r.level);
        Files.put(x, "frequency", r.frequency);
        Files.put(x, "security", security(r.capabilities));
        byBssid.put(String.valueOf(r.BSSID), x);
      }
      JSONArray near = new JSONArray();
      for (JSONObject x : byBssid.values()) near.put(x);
      Files.put(o, "nearby", near);
      if (near.length() == 0) Files.put(o, "nearbyWhy", "none heard (Android looks again a few times a minute at most)");
    } else Files.put(o, "nearbyWhy", wm == null || !wm.isWifiEnabled() ? "Wi-Fi is off on the phone" : WIFI_WHY);
    Files.put(o, "missing", missing);
    return o;
  }

  static String radio(int t) {
    switch (t) {
      case 20: return "5G";
      case 13: return "LTE";
      case 15: case 10: case 9: case 8: return "HSPA";
      case 3: return "3G";
      case 2: return "EDGE";
      case 1: return "GPRS";
      case 18: return "Wi-Fi calling";
      default: return null;
    }
  }

  static String security(String caps) {
    if (caps == null) return "";
    String c = caps.toUpperCase(Locale.ROOT);
    if (c.contains("SAE")) return "WPA3";
    if (c.contains("EAP")) return "WPA Enterprise";
    if (c.contains("OWE")) return "Enhanced Open";
    if (c.contains("WPA2") || c.contains("RSN")) return "WPA2";
    if (c.contains("WPA")) return "WPA";
    if (c.contains("WEP")) return "WEP";
    return "open";
  }

  /* -- (0.0.26) the Bluetooth devices around it ---------------------------------------------------------------------- */

  static final String BLE_OFF = "Nearby devices or Location is off for PocketGod: let both in the phone's Settings, under Apps, PocketGod, "
      + "Permissions.";
  final Map<String, JSONObject> bleSeen = new LinkedHashMap<String, JSONObject>();
  final ScanCallback bleHeard = new ScanCallback() {
    public void onScanResult(int type, final ScanResult r) {
      main.post(new Runnable() {
        public void run() {
          bleFound(r);
        }
      });
    }

    public void onBatchScanResults(final List<ScanResult> rs) {
      main.post(new Runnable() {
        public void run() {
          for (ScanResult r : rs) bleFound(r);
        }
      });
    }

    public void onScanFailed(final int code) {
      main.post(new Runnable() {
        public void run() {
          bleRefused("The phone couldn't look for Bluetooth devices (Android's code " + code + ").");
        }
      });
    }
  };
  final Runnable bleDone = new Runnable() {
    public void run() {
      if (bleAsk == null) return;
      bleStop();
      JSONObject o = Files.answer(true);
      JSONArray list = new JSONArray();
      for (JSONObject d : bleSeen.values()) list.put(d);
      Files.put(o, "devices", list);
      if (list.length() == 0 && !seesWifi()) Files.put(o, "why", "Android hears them only with Location on");
      String id = bleAsk;
      bleAsk = null;
      app.answer(id, o);
    }
  };

  String[] bleNeeds() {
    return Build.VERSION.SDK_INT >= 31 ? new String[] {BLE_SCAN, Manifest.permission.ACCESS_FINE_LOCATION}
        : new String[] {Manifest.permission.ACCESS_FINE_LOCATION};
  }

  BluetoothAdapter adapter() {
    BluetoothManager bm = (BluetoothManager) app.getSystemService(Context.BLUETOOTH_SERVICE);
    return bm == null || !app.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) ? null : bm.getAdapter();
  }

  void bluetooth(String id, JSONObject a) {
    if (bleAsk != null) {
      app.answer(id, refused("The phone is already looking for Bluetooth devices: ask again in a moment."));
      return;
    }
    BluetoothAdapter ad = adapter();
    if (ad == null) {
      app.answer(id, refused("This phone has no Bluetooth Low Energy PocketGod can use."));
      return;
    }
    if (!ad.isEnabled()) {
      app.answer(id, refused("Bluetooth is turned off on the phone: turn it on in its quick settings."));
      return;
    }
    bleAsk = id;
    bleFor = Math.max(1, Math.min(30, a.optInt("seconds", 8)));
    if (!has(bleNeeds())) {
      app.requestPermissions(bleNeeds(), ASK_BLE);
      return;                                              // (the rest once the user answers: permitted)
    }
    scan();
  }

  void scan() {
    BluetoothAdapter ad = adapter();
    BluetoothLeScanner sc = ad == null ? null : ad.getBluetoothLeScanner();
    if (sc == null) {
      bleRefused("Bluetooth is turned off on the phone: turn it on in its quick settings.");
      return;
    }
    bleSeen.clear();
    try {
      sc.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), bleHeard);
    } catch (SecurityException e) {
      bleRefused(BLE_OFF);
      return;
    }
    main.postDelayed(bleDone, bleFor * 1000L);
  }

  void bleStop() {
    main.removeCallbacks(bleDone);
    BluetoothAdapter ad = adapter();
    BluetoothLeScanner sc = ad == null ? null : ad.getBluetoothLeScanner();
    try {
      if (sc != null) sc.stopScan(bleHeard);
    } catch (Exception e) {
      // (Bluetooth went off meanwhile)
    }
  }

  void bleRefused(String why) {
    if (bleAsk == null) return;
    bleStop();
    String id = bleAsk;
    bleAsk = null;
    app.answer(id, refused(why));
  }

  static final String BASE_UUID = "-0000-1000-8000-00805F9B34FB";

  void bleFound(ScanResult r) {
    if (bleAsk == null || r == null || r.getDevice() == null) return;
    String key = r.getDevice().getAddress();
    JSONObject e = new JSONObject();
    Files.put(e, "id", key);
    ScanRecord rec = r.getScanRecord();
    String name = rec == null ? null : rec.getDeviceName();
    Files.put(e, "name", name == null ? "" : name);
    Files.put(e, "rssi", r.getRssi());
    if (rec != null && rec.getTxPowerLevel() != Integer.MIN_VALUE) Files.put(e, "tx", rec.getTxPowerLevel());
    JSONArray services = new JSONArray();
    if (rec != null && rec.getServiceUuids() != null) {
      for (ParcelUuid u : rec.getServiceUuids()) services.put(shortUuid(u.toString()));
    }
    Files.put(e, "services", services);
    SparseArray<byte[]> maker = rec == null ? null : rec.getManufacturerSpecificData();
    if (maker != null && maker.size() > 0) {
      int company = maker.keyAt(0);
      Files.put(e, "maker", String.format(Locale.ROOT, "0x%04X ", company) + hex(maker.valueAt(0), 46, ""));
    }
    Object connectable = newer(r, "isConnectable", null);
    if (connectable instanceof Boolean) Files.put(e, "connectable", connectable);
    bleSeen.put(key, e);
  }

  /* A service's identifier, a short one as an iPhone says it (FE2C, not 0000FE2C-0000-1000-8000-00805F9B34FB). */
  static String shortUuid(String uuid) {
    String t = uuid.toUpperCase(Locale.ROOT);
    return t.startsWith("0000") && t.endsWith(BASE_UUID) && t.length() == 36 ? t.substring(4, 8) : t;
  }

  static String hex(byte[] b, int most, String between) {
    if (b == null) return "";
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < b.length && i < most; i++) {
      if (i > 0) s.append(between);
      s.append(String.format(Locale.ROOT, "%02X", b[i] & 0xff));
    }
    if (b.length > most) s.append("...");
    return s.toString();
  }

  /* -- (0.0.26) an NFC tag ------------------------------------------------------------------------------------------ */

  final Runnable nfcLate = new Runnable() {
    public void run() {
      nfcDone(refused("No tag came within a minute: nothing was read."));
    }
  };

  void nfc(String id, JSONObject a) {
    if (nfcAsk != null) {
      app.answer(id, refused("The phone is already waiting for a tag: hold one to it, or ask again in a minute."));
      return;
    }
    NfcAdapter nfc = NfcAdapter.getDefaultAdapter(app);
    if (nfc == null) {
      app.answer(id, refused("This phone has no NFC."));
      return;
    }
    if (!nfc.isEnabled()) {
      app.answer(id, refused("NFC is off on the phone: turn it on in its quick settings, or Settings, Connected devices."));
      return;
    }
    nfcAsk = id;
    nfc.enableReaderMode(app, new NfcAdapter.ReaderCallback() {
      public void onTagDiscovered(Tag tag) {
        final JSONObject o = tagRead(tag);
        main.post(new Runnable() {
          public void run() {
            nfcDone(o);
          }
        });
      }
    }, NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B | NfcAdapter.FLAG_READER_NFC_F | NfcAdapter.FLAG_READER_NFC_V, null);
    String why = a.optString("why", "").trim();
    Toast.makeText(app, (why.isEmpty() ? "An agent asks to read a tag" : why) + ": hold it to the back of the phone.", Toast.LENGTH_LONG).show();
    main.postDelayed(nfcLate, 60000);
  }

  void nfcDone(JSONObject o) {
    if (nfcAsk == null) return;
    main.removeCallbacks(nfcLate);
    try {
      NfcAdapter.getDefaultAdapter(app).disableReaderMode(app);
    } catch (Exception e) {
      // (the screen went away meanwhile)
    }
    String id = nfcAsk;
    nfcAsk = null;
    app.answer(id, o);
  }

  static JSONObject tagRead(Tag tag) {
    JSONObject o = Files.answer(true);
    // (0.0.27) What an iPhone reads too: the tag's NDEF records (its identifier and kinds, which an iPhone's NDEF
    // reading doesn't give, are left out).
    Ndef ndef = Ndef.get(tag);
    Files.put(o, "kind", "NDEF");
    JSONArray records = new JSONArray();
    NdefMessage m = ndef == null ? null : ndef.getCachedNdefMessage();
    if (m != null) for (NdefRecord r : m.getRecords()) records.put(recordOf(r));
    Files.put(o, "records", records);
    return o;
  }

  static JSONObject recordOf(NdefRecord r) {
    JSONObject x = new JSONObject();
    byte[] type = r.getType(), p = r.getPayload();
    if (r.getTnf() == NdefRecord.TNF_WELL_KNOWN && Arrays.equals(type, NdefRecord.RTD_TEXT) && p.length > 0) {
      int lang = p[0] & 0x3f;
      java.nio.charset.Charset cs = (p[0] & 0x80) != 0 ? java.nio.charset.Charset.forName("UTF-16") : Files.UTF8;
      Files.put(x, "type", "text");
      Files.put(x, "text", 1 + lang <= p.length ? new String(p, 1 + lang, p.length - 1 - lang, cs) : "");
      return x;
    }
    Uri u = r.toUri();
    if (u != null && !"vnd.android.nfc".equals(u.getScheme())) {
      Files.put(x, "type", "link");
      Files.put(x, "uri", u.toString());
      return x;
    }
    String mime = r.toMimeType();
    Files.put(x, "type", mime != null ? mime : type.length > 0 ? new String(type, Files.UTF8) : "data");
    Files.put(x, "data", mime != null && mime.startsWith("text/") ? new String(p, Files.UTF8) : hex(p, 240, ""));
    return x;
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
  /* -- (0.0.27) steps since midnight, as an iPhone counts them: Android's step counter counts from when the phone
     started, so the count at midnight is kept (an alarm at midnight reads it: StepsAtMidnight), and today's steps are
     the count now less that one. The phone started today: its count is today's. Neither: the first count PocketGod
     reads today is kept, and the answer says so. */

  static final String STEPS_KEPT = "steps";

  static String today() {
    java.util.Calendar c = java.util.Calendar.getInstance();
    return c.get(java.util.Calendar.YEAR) + "-" + c.get(java.util.Calendar.DAY_OF_YEAR);
  }

  static long midnight(int daysOn) {
    java.util.Calendar c = java.util.Calendar.getInstance();
    c.set(java.util.Calendar.HOUR_OF_DAY, 0);
    c.set(java.util.Calendar.MINUTE, 0);
    c.set(java.util.Calendar.SECOND, 0);
    c.set(java.util.Calendar.MILLISECOND, 0);
    c.add(java.util.Calendar.DAY_OF_YEAR, daysOn);
    return c.getTimeInMillis();
  }

  /** Today's steps from the counter's reading now, or -1 when today's start isn't known (the first count is kept then). */
  static long stepsSinceMidnight(Context c, long count) {
    android.content.SharedPreferences kept = c.getSharedPreferences(STEPS_KEPT, Context.MODE_PRIVATE);
    String day = today();
    boolean startedToday = System.currentTimeMillis() - SystemClock.elapsedRealtime() >= midnight(0);
    if (startedToday) return count;
    if (day.equals(kept.getString("day", "")) && kept.getLong("base", -1) >= 0) {
      long base = kept.getLong("base", 0);
      if (count >= base) return count - base;
      return count;                                  // (the counter began again: the phone restarted since)
    }
    kept.edit().putString("day", day).putLong("base", count).putBoolean("exact", false).apply();
    return -1;
  }

  static void atMidnight(Context c) {
    AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    PendingIntent pi = PendingIntent.getBroadcast(c, 77, new Intent(c, StepsAtMidnight.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, midnight(1) + 5000, pi);
  }

  /** At midnight: the step counter's reading, kept as the new day's start. */
  public static final class StepsAtMidnight extends BroadcastReceiver {
    @Override
    public void onReceive(final Context c, Intent i) {
      final PendingResult done = goAsync();
      final SensorManager sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
      Sensor counter = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
      if (counter == null || c.checkSelfPermission(STEPS) != PackageManager.PERMISSION_GRANTED) {
        done.finish();
        return;
      }
      final Handler h = new Handler(Looper.getMainLooper());
      final SensorEventListener[] listen = new SensorEventListener[1];
      final Runnable stop = new Runnable() {
        public void run() {
          sm.unregisterListener(listen[0]);
          done.finish();
        }
      };
      listen[0] = new SensorEventListener() {
        public void onSensorChanged(SensorEvent e) {
          c.getSharedPreferences(STEPS_KEPT, Context.MODE_PRIVATE).edit().putString("day", today()).putLong("base", (long) e.values[0])
              .putBoolean("exact", true).apply();
          h.removeCallbacks(stop);
          stop.run();
        }

        public void onAccuracyChanged(Sensor s, int accuracy) {
        }
      };
      sm.registerListener(listen[0], counter, SensorManager.SENSOR_DELAY_NORMAL);
      h.postDelayed(stop, 8000);
      atMidnight(c);
    }
  }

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
