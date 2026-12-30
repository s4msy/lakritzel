package app.lakritzel;

import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import app.lakritzel.kern.Eingang;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    /** Beim Drehen oder aus der Liste der letzten Apps kommt derselbe Auftrag noch einmal. */
    private boolean erledigt;

    @Override
    public void onCreate(Bundle zustand) {
        erledigt = zustand != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        super.onCreate(zustand);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView seite = bridge == null ? null : bridge.getWebView();
                if (seite != null && seite.canGoBack()) seite.goBack();
                else finish();
            }
        });
    }

    @Override
    protected void load() {
        registerPlugin(KernPlugin.class);
        super.load();
        bridge.setWebViewClient(new Dateien(bridge));
    }

    /** Capacitor ruft das auch beim Start auf. */
    @Override
    protected void onNewIntent(Intent auftrag) {
        super.onNewIntent(auftrag);
        if (!erledigt) annehmen(auftrag);
        erledigt = false;
    }

    @Override
    public void onStop() {
        super.onStop();
        Nebenbei.planen(this);
    }

    /** Hebt auf, was eine andere App teilt. Lesen darf Lakritzel die Bilder nur jetzt, deshalb werden sie gleich kopiert. */
    private void annehmen(Intent auftrag) {
        List<Uri> orte = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(auftrag.getAction())) {
            Uri ort = auftrag.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            if (ort != null) orte.add(ort);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(auftrag.getAction())) {
            List<Uri> alle = auftrag.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
            if (alle != null) orte.addAll(alle);
        } else return;
        ContentResolver leser = getContentResolver();
        List<Eingang.Bild> bilder = new ArrayList<>();
        for (Uri ort : orte) {
            // Eine fremde App könnte sonst auf eine Datei von Lakritzel selbst zeigen, etwa das Token.
            if (ort == null || !ContentResolver.SCHEME_CONTENT.equals(ort.getScheme()) || String.valueOf(ort.getAuthority()).contains(getPackageName())) continue;
            String typ = leser.getType(ort);
            bilder.add(new Eingang.Bild(typ == null ? "" : typ, () -> leser.openInputStream(ort)));
        }
        String titel = text(auftrag, Intent.EXTRA_SUBJECT);
        if (titel.isEmpty()) titel = text(auftrag, Intent.EXTRA_TITLE);
        String ueberschrift = titel;
        String inhalt = text(auftrag, Intent.EXTRA_TEXT);
        if (bilder.isEmpty() && titel.isEmpty() && inhalt.isEmpty()) return;
        new Thread(() -> {
            try {
                Kern.eingang(this).annehmen(ueberschrift, inhalt, bilder);
            } catch (Exception e) {
                Log.e("Lakritzel", "Geteiltes ließ sich nicht aufheben", e);
            }
            PluginHandle kern = bridge == null ? null : bridge.getPlugin("Kern");
            if (kern != null && kern.getInstance() instanceof KernPlugin k) k.geteilt();
        }).start();
    }

    private static String text(Intent auftrag, String name) {
        CharSequence t = auftrag.getCharSequenceExtra(name);
        return t == null ? "" : t.toString();
    }
}
