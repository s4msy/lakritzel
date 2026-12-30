package app.lakritzel;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;
import app.lakritzel.kern.Fehler;
import java.util.concurrent.TimeUnit;

/** Gleicht ab, während Lakritzel geschlossen ist. Wann genau, entscheidet Android nach Netz und Akku. */
public class Nebenbei extends JobService {
    private static final int REGELMAESSIG = 1;
    private static final int GLEICH = 2;

    /** Beim Weglegen der App: Das Letzte soll hinaus, sobald Netz da ist, und danach etwa stündlich nachgesehen werden. */
    static void planen(Context kontext) {
        JobScheduler plan = kontext.getSystemService(JobScheduler.class);
        ComponentName wer = new ComponentName(kontext, Nebenbei.class);
        if (plan.getPendingJob(REGELMAESSIG) == null) {
            plan.schedule(new JobInfo.Builder(REGELMAESSIG, wer).setPeriodic(TimeUnit.HOURS.toMillis(1)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
        }
        plan.schedule(new JobInfo.Builder(GLEICH, wer).setMinimumLatency(5_000).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }

    @Override
    public boolean onStartJob(JobParameters auftrag) {
        new Thread(() -> {
            boolean nochmal = false;
            try {
                Kern.ablage(this).nebenbei();
            } catch (Fehler e) {
                // Ohne Netz später noch einmal. Alles andere zeigt die Oberfläche beim nächsten Öffnen.
                nochmal = e.art.equals("netz");
            } catch (Throwable e) {
                Log.w("Lakritzel", "Abgleich im Hintergrund", e);
            }
            jobFinished(auftrag, nochmal);
        }).start();
        return true;
    }

    /** Android braucht die Zeit anderswo. Der Lauf endet von selbst, spätestens mit der Frist im Netz. */
    @Override
    public boolean onStopJob(JobParameters auftrag) {
        return true;
    }
}
