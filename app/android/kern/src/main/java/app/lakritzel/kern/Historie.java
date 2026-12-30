package app.lakritzel.kern;

import java.io.IOException;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.eclipse.jgit.diff.DiffEntry;
import org.eclipse.jgit.diff.RenameDetector;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.PersonIdent;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.revwalk.RevCommit;
import org.eclipse.jgit.revwalk.RevSort;
import org.eclipse.jgit.revwalk.RevWalk;
import org.eclipse.jgit.treewalk.EmptyTreeIterator;
import org.eclipse.jgit.treewalk.TreeWalk;
import org.eclipse.jgit.treewalk.filter.AndTreeFilter;
import org.eclipse.jgit.treewalk.filter.TreeFilter;

/** Liest, wann sich welche Notiz geändert hat. Die Auswertung teilen sich App und Server (src/lib/historie.ts). */
final class Historie {
    /** `art`: text, weg (gelöscht) oder umzug (kam unter `vorher` von woanders) */
    record Schritt(String art, String pfad, String vorher, String blob, String blobDavor) {}

    record Eintrag(String commit, String eltern, String zeit, String name, String email, String betreff, List<Schritt> schritte) {}

    private static final TreeFilter NOTIZEN = new TreeFilter() {
        @Override
        public boolean include(TreeWalk w) {
            return w.isSubtree() || Pfade.istNotiz(w.getPathString());
        }

        @Override
        public boolean shouldBeRecursive() {
            return true;
        }

        @Override
        public TreeFilter clone() {
            return this;
        }
    };

    private Historie() {}

    static List<Eintrag> lesen(Repository r, ObjectId kopf) throws IOException {
        List<Eintrag> alle = new ArrayList<>();
        try (RevWalk w = new RevWalk(r)) {
            w.sort(RevSort.TOPO);
            w.sort(RevSort.COMMIT_TIME_DESC, true);
            w.markStart(w.parseCommit(kopf));
            for (RevCommit c : w) {
                List<Schritt> schritte = schritte(r, w, c);
                if (schritte.isEmpty()) continue;
                PersonIdent wer = c.getAuthorIdent();
                String zeit = wer.getWhenAsInstant().atZone(wer.getZoneId()).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
                String eltern = c.getParentCount() > 0 ? c.getParent(0).name() : "";
                alle.add(new Eintrag(c.name(), eltern, zeit, wer.getName(), wer.getEmailAddress(), c.getShortMessage(), schritte));
            }
        }
        return alle;
    }

    private static List<Schritt> schritte(Repository r, RevWalk w, RevCommit c) throws IOException {
        List<Schritt> aus = new ArrayList<>();
        int eltern = c.getParentCount();
        try (TreeWalk t = new TreeWalk(r)) {
            t.setRecursive(true);
            if (eltern == 0) t.addTree(new EmptyTreeIterator());
            for (RevCommit e : c.getParents()) t.addTree(w.parseCommit(e).getTree());
            t.addTree(c.getTree());
            t.setFilter(AndTreeFilter.create(NOTIZEN, TreeFilter.ANY_DIFF));
            if (eltern > 1) {
                // Zusammenführungen zählen nur, wo sie selbst Text ergeben haben, also zu keiner Seite passen.
                while (t.next()) {
                    boolean eigen = true;
                    for (int i = 0; i < eltern; i++) eigen &= !t.idEqual(i, eltern);
                    if (eigen) aus.add(schritt(t.getPathString(), t.getObjectId(eltern), t.getObjectId(eltern - 1)));
                }
                return aus;
            }
            List<DiffEntry> diff = DiffEntry.scan(t);
            if (diff.stream().anyMatch(d -> d.getChangeType() == DiffEntry.ChangeType.ADD) && diff.stream().anyMatch(d -> d.getChangeType() == DiffEntry.ChangeType.DELETE)) {
                RenameDetector umzug = new RenameDetector(r);
                umzug.setRenameScore(50);
                umzug.addAll(diff);
                diff = umzug.compute();
            }
            for (DiffEntry d : diff) {
                String neu = d.getNewPath();
                switch (d.getChangeType()) {
                    case RENAME, COPY -> aus.add(new Schritt("umzug", neu, d.getOldPath(), d.getNewId().name(), d.getOldId().name()));
                    case DELETE -> aus.add(schritt(d.getOldPath(), ObjectId.zeroId(), d.getOldId().toObjectId()));
                    default -> aus.add(schritt(neu, d.getNewId().toObjectId(), d.getOldId().toObjectId()));
                }
            }
        }
        return aus;
    }

    private static Schritt schritt(String pfad, ObjectId blob, ObjectId davor) {
        return new Schritt(blob.equals(ObjectId.zeroId()) ? "weg" : "text", pfad, null, blob.name(), davor.name());
    }
}
