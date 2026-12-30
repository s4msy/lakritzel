package app.lakritzel;

import android.util.Log;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import app.lakritzel.kern.Fehler;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Verbindet die Oberfläche mit dem Git-Kern (app/src/lib/bruecke.ts). */
@CapacitorPlugin(name = "Kern")
public class KernPlugin extends Plugin {
    private final ExecutorService arbeiter = Executors.newCachedThreadPool();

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
