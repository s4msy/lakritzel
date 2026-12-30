package app.lakritzel;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintManager;
import android.util.Log;
import android.view.View;
import android.view.Window;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import app.lakritzel.kern.Fehler;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.nio.file.Path;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Verbindet die Oberfläche mit dem Git-Kern (app/src/lib/bruecke.ts). */
@CapacitorPlugin(name = "Kern")
public class KernPlugin extends Plugin {
    private final ExecutorService arbeiter = Executors.newCachedThreadPool();

    /** Exportiertes liegt nur für die App bereit, die es anzeigt. */
    @Override
    public void load() {
        File[] alte = new File(getContext().getCacheDir(), "export").listFiles();
        if (alte != null) for (File f : alte) f.delete();
    }

    @PluginMethod
    public void ruf(PluginCall ruf) {
        String methode = ruf.getString("methode", "");
        JSObject daten = ruf.getObject("daten", new JSObject());
        arbeiter.execute(() -> {
            try {
                JSONObject aus = Kern.rufe(getContext()).ausfuehren(methode, daten, t -> notifyListeners("fortschritt", new JSObject().put("text", t)));
                ruf.resolve(JSObject.fromJSONObject(aus));
            } catch (Fehler e) {
                if (e.getCause() != null) Log.w("Lakritzel", methode, e);
                ruf.reject(e.getMessage(), e.art);
            } catch (Throwable e) {
                // Auch fehlende Klassen sollen eine Meldung ergeben und keinen Absturz.
                Log.e("Lakritzel", methode, e);
                ruf.reject("Unerwarteter Fehler: " + e, "sonst");
            }
        });
    }

    /** Holt eine Datei vom Lakritzel-Server und zeigt sie in der App, die dafür da ist. Gibt es keine, lässt sie sich weitergeben. */
    @PluginMethod
    public void datei(PluginCall ruf) {
        String pfad = ruf.getString("pfad", "");
        String notiz = ruf.getString("name", "").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        arbeiter.execute(() -> {
            try {
                Path ordner = getContext().getCacheDir().toPath().resolve("export");
                Path ziel = Kern.server(getContext()).laden(pfad, ordner, notiz, ruf.getString("format", "pdf"));
                String name = ziel.getFileName().toString();
                Uri ort = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", ziel.toFile());
                String art = name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".zip") ? "application/zip" : "text/plain";
                Intent zeigen = new Intent(Intent.ACTION_VIEW).setDataAndType(ort, art).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        if (!art.equals("application/pdf")) throw new ActivityNotFoundException();
                        getActivity().startActivity(zeigen);
                    } catch (ActivityNotFoundException e) {
                        Intent weiter = new Intent(Intent.ACTION_SEND).setType(art).putExtra(Intent.EXTRA_STREAM, ort).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        weiter.setClipData(ClipData.newRawUri(null, ort));
                        getActivity().startActivity(Intent.createChooser(weiter, name));
                    }
                    ruf.resolve();
                });
            } catch (Fehler e) {
                ruf.reject(e.getMessage(), e.art);
            } catch (Throwable e) {
                Log.e("Lakritzel", "datei", e);
                ruf.reject("Unerwarteter Fehler: " + e, "sonst");
            }
        });
    }

    /** Öffnet das Druckfenster von Android, dort geht auch „Als PDF speichern“. */
    @PluginMethod
    public void drucken(PluginCall ruf) {
        String titel = ruf.getString("titel", "Lakritzel");
        getActivity().runOnUiThread(() -> {
            getActivity().getSystemService(PrintManager.class).print(titel, bridge.getWebView().createPrintDocumentAdapter(titel), null);
            ruf.resolve();
        });
    }

    @PluginMethod
    public void kopieren(PluginCall ruf) {
        getContext().getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Lakritzel", ruf.getString("text", "")));
        ruf.resolve();
    }

    /** Eine andere App hat etwas geteilt. Hört die Oberfläche noch nicht zu, erfährt sie es, sobald sie so weit ist. */
    void geteilt() {
        notifyListeners("geteilt", new JSObject(), true);
    }

    /** Statusleiste und Navigationsleiste folgen dem Hell/Dunkel-Schalter der App. */
    @PluginMethod
    public void farbe(PluginCall ruf) {
        boolean dunkel = Boolean.TRUE.equals(ruf.getBoolean("dunkel", false));
        getActivity().runOnUiThread(() -> {
            Window fenster = getActivity().getWindow();
            View flaeche = fenster.getDecorView();
            flaeche.setBackgroundColor(getContext().getColor(dunkel ? R.color.papier_dunkel : R.color.papier_hell));
            WindowInsetsControllerCompat leisten = WindowCompat.getInsetsController(fenster, flaeche);
            leisten.setAppearanceLightStatusBars(!dunkel);
            leisten.setAppearanceLightNavigationBars(!dunkel);
            ruf.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        // Angefangenes darf noch fertig werden, etwa ein Abgleich.
        arbeiter.shutdown();
    }
}
