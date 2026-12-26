<script lang="ts">
	import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
	import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
	import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
	import { languages } from '@codemirror/language-data';
	import { EditorSelection, EditorState, StateEffect, StateField } from '@codemirror/state';
	import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from '@codemirror/view';
	import { tags as t } from '@lezer/highlight';
	import { basicSetup } from 'codemirror';
	import { redo, undo } from '@codemirror/commands';
	import { onMount } from 'svelte';
	import { bilderAus } from '#lib/bild.ts';
	import type { Auftrag } from '#lib/kritzeln/befehle.ts';
	import { textAusrichten } from '#lib/kritzeln/textausrichtung.ts';
	import type { Fund } from '#lib/suche.ts';
	import { AUSWAHL, notizlink, notizname, ordnerVon, vorschlaege } from '#lib/verknuepfung.ts';
	import { textfunde, type Vergleich } from '#lib/vergleich.ts';

	let {
		pfad,
		notizen,
		vergleich = null,
		beiAenderung,
		beiSpeichern,
		beiScroll,
		beiFokus,
		beiBildern
	}: {
		pfad: string;
		/** Zur Auswahl beim Tippen von `[[` */
		notizen: string[];
		vergleich?: Vergleich | null;
		beiAenderung: (text: string) => void;
		beiSpeichern: () => void;
		beiScroll: (zeile: number) => void;
		beiFokus: () => void;
		beiBildern: (bilder: File[]) => void;
	} = $props();

	let halter: HTMLDivElement;
	let view: EditorView | undefined;
	let still = false;

	const farben = HighlightStyle.define([
		{ tag: t.heading, color: 'var(--color-primary)', fontWeight: '700' },
		{ tag: t.strong, fontWeight: '700' },
		{ tag: t.emphasis, fontStyle: 'italic' },
		{ tag: t.strikethrough, textDecoration: 'line-through' },
		{ tag: [t.link, t.url], color: 'var(--color-link)' },
		{ tag: [t.monospace, t.string], color: 'var(--color-code)' },
		{ tag: [t.keyword, t.operatorKeyword], color: 'var(--color-primary)' },
		{ tag: [t.number, t.bool, t.atom], color: 'var(--color-link)' },
		{ tag: [t.comment, t.meta, t.processingInstruction, t.contentSeparator, t.quote], color: 'var(--color-muted)' }
	]);

	/** Setzt oder entfernt eine Auszeichnung um die Auswahl. */
	const umschliessen = (marke: string) => (v: EditorView) => {
		const n = marke.length;
		v.dispatch(
			v.state.changeByRange((r) => {
				const davor = v.state.sliceDoc(Math.max(0, r.from - n), r.from);
				const danach = v.state.sliceDoc(r.to, r.to + n);
				if (davor === marke && danach === marke) {
					return {
						changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }],
						range: EditorSelection.range(r.from - n, r.to - n)
					};
				}
				return {
					changes: [{ from: r.from, insert: marke }, { from: r.to, insert: marke }],
					range: EditorSelection.range(r.from + n, r.to + n)
				};
			}),
			{ userEvent: 'input' }
		);
		return true;
	};

	/* ---------- Änderungen gegenüber einer anderen Fassung ---------- */

	class Geloescht extends WidgetType {
		readonly text: string;
		constructor(text: string) {
			super();
			this.text = text;
		}
		eq(o: Geloescht) {
			return o.text === this.text;
		}
		toDOM() {
			const el = document.createElement('span');
			el.className = 'vgl-weg';
			el.textContent = this.text.replace(/\n+$/, '') || '↵';
			return el;
		}
	}

	const setzen = StateEffect.define<DecorationSet>();
	const unterschiede = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update(da, tr) {
			let d = da.map(tr.changes);
			for (const e of tr.effects) if (e.is(setzen)) d = e.value;
			return d;
		},
		provide: (f) => EditorView.decorations.from(f)
	});
	const fundeSetzen = StateEffect.define<DecorationSet>();
	const fundstellen = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update: (da, tr) => tr.effects.find((e) => e.is(fundeSetzen))?.value ?? da.map(tr.changes),
		provide: (f) => EditorView.decorations.from(f)
	});

	let rechner: ReturnType<typeof setTimeout> | undefined;

	function hervorheben(v: Vergleich | null) {
		clearTimeout(rechner);
		if (!view?.state.field(unterschiede, false)) return;
		const funde = v ? textfunde(view.state.doc.toString(), v) : [];
		const marken = funde.map((f) =>
			f.art === 'weg'
				? Decoration.widget({ widget: new Geloescht(f.text), side: -1 }).range(f.von)
				: Decoration.mark({ class: `vgl-${f.art}` }).range(f.von, f.bis)
		);
		view.dispatch({ effects: setzen.of(Decoration.set(marken, true)) });
	}

	$effect(() => hervorheben(vergleich));

	/** Wer `[[` tippt, wählt eine Notiz aus und bekommt einen gewöhnlichen Link. */
	function notizwahl({ state, pos }: CompletionContext): CompletionResult | null {
		const zeile = state.doc.lineAt(pos);
		const treffer = notizen.length && AUSWAHL.exec(zeile.text.slice(0, pos - zeile.from));
		if (!treffer) return null;
		// In der Shell bedeutet [[ etwas anderes.
		for (let n: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
			if (/Code/.test(n.name)) return null;
		}
		return {
			from: pos - treffer[1].length,
			filter: false,
			options: vorschlaege(notizen, pfad, treffer[1]).map((p) => ({
				label: notizname(p),
				detail: ordnerVon(p),
				apply: (v, _, von, bis) => {
					// Der Editor schließt die Klammern beim Tippen von selbst.
					const ende = v.state.sliceDoc(bis, bis + 2) === ']]' ? bis + 2 : bis;
					const insert = notizlink(pfad, p);
					v.dispatch({ changes: { from: von - 2, to: ende, insert }, selection: { anchor: von - 2 + insert.length }, userEvent: 'input.complete' });
				}
			}))
		};
	}

	const erweiterungen = [
		EditorState.languageData.of(() => [{ autocomplete: notizwahl }]),
		unterschiede,
		fundstellen,
		keymap.of([
			{ key: 'Mod-s', preventDefault: true, run: () => (beiSpeichern(), true) },
			{ key: 'Mod-b', preventDefault: true, run: umschliessen('**') },
			{ key: 'Mod-i', preventDefault: true, run: umschliessen('*') }
		]),
		basicSetup,
		markdown({ base: markdownLanguage, codeLanguages: languages }),
		syntaxHighlighting(farben),
		EditorView.lineWrapping,
		EditorView.contentAttributes.of({ 'aria-label': 'Markdown-Text', spellcheck: 'true', lang: 'de' }),
		EditorView.updateListener.of((u) => {
			if (u.docChanged && vergleich) {
				clearTimeout(rechner);
				rechner = setTimeout(() => hervorheben(vergleich), 200);
			}
			if (u.docChanged && !still) beiAenderung(u.state.doc.toString());
		}),
		EditorView.domEventHandlers({
			focus: () => beiFokus(),
			paste: (e) => {
				const bilder = bilderAus(e.clipboardData);
				if (bilder.length) beiBildern(bilder);
				return bilder.length > 0;
			},
			drop: (e, v) => {
				const bilder = bilderAus(e.dataTransfer);
				if (!bilder.length) return false;
				e.preventDefault();
				v.dispatch({ selection: { anchor: v.posAtCoords({ x: e.clientX, y: e.clientY }, false) } });
				beiBildern(bilder);
				return true;
			},
			scroll: (_, v) => {
				if (!v.scrollDOM.offsetParent) return;
				const hoehe = v.scrollDOM.getBoundingClientRect().top - v.documentTop;
				if (hoehe <= 0) return beiScroll(0);
				const block = v.lineBlockAtHeight(hoehe);
				beiScroll(v.state.doc.lineAt(block.from).number - 1 + Math.min(1, (hoehe - block.top) / block.height));
			}
		}),
		EditorState.phrases.of({
			Completions: 'Notiz verknüpfen', Find: 'Suchen', Replace: 'Ersetzen', next: 'weiter', previous: 'zurück', all: 'alle',
			'match case': 'Groß/klein', regexp: 'Regex', 'by word': 'ganzes Wort',
			replace: 'ersetzen', 'replace all': 'alle ersetzen', close: 'schließen'
		})
	];

	onMount(() => {
		view = new EditorView({ parent: halter });
		return () => {
			clearTimeout(rechner);
			view?.destroy();
		};
	});

	/** Lädt eine andere Notiz, mit frischer Rückgängig-Liste. */
	export function laden(text: string) {
		view?.setState(EditorState.create({ doc: text, extensions: erweiterungen }));
		hervorheben(vergleich);
		view?.scrollDOM.scrollTo(0, 0);
	}

	/** Übernimmt eine neuere Fassung derselben Notiz. Nur die geänderte Stelle wird ersetzt, das hält den Cursor. */
	export function aktualisieren(text: string) {
		if (!view) return;
		const alt = view.state.doc.toString();
		if (alt === text) return;
		const kurz = Math.min(alt.length, text.length);
		let von = 0;
		while (von < kurz && alt[von] === text[von]) von++;
		let hinten = 0;
		while (hinten < kurz - von && alt[alt.length - 1 - hinten] === text[text.length - 1 - hinten]) hinten++;
		still = true;
		view.dispatch({ changes: { from: von, to: alt.length - hinten, insert: text.slice(von, text.length - hinten) } });
		still = false;
	}

	/** Setzt oder entfernt ein Zeichen am Anfang aller gewählten Zeilen. */
	function zeilenanfang(v: EditorView, muster: RegExp, neu: (nummer: number) => string) {
		const { doc, selection } = v.state;
		const zeilen = [];
		for (let n = doc.lineAt(selection.main.from).number; n <= doc.lineAt(selection.main.to).number; n++) zeilen.push(doc.line(n));
		const alle = zeilen.every((z, i) => neu(i) && z.text.startsWith(neu(i)));
		const changes = zeilen.map((z, i) => ({ from: z.from, to: z.from + (muster.exec(z.text)?.[0].length ?? 0), insert: alle ? '' : neu(i) }));
		v.dispatch({ changes, userEvent: 'input' });
	}

	function einfuegen(v: EditorView, text: string, alsBlock = false) {
		const { from, to } = v.state.selection.main;
		const zeile = v.state.doc.lineAt(to);
		if (!alsBlock) return v.dispatch(v.state.replaceSelection(text), { userEvent: 'input' });
		const insert = `${zeile.text.trim() ? '\n\n' : ''}${text}\n`;
		const wo = zeile.text.trim() ? { from: zeile.to, to: zeile.to } : { from: Math.min(from, zeile.from), to: zeile.to };
		v.dispatch({ changes: { ...wo, insert }, selection: { anchor: wo.from + insert.length }, userEvent: 'input' });
	}

	/** Rollt die Quellzeile an den oberen Rand. Nachkommastellen meinen die Stelle innerhalb der Zeile. */
	export function zeige(zeile: number) {
		const v = view;
		if (!v?.scrollDOM.offsetParent) return;
		if (zeile <= 0) return v.scrollDOM.scrollTo(0, 0);
		const ziel = Math.min(zeile, v.state.doc.lines);
		const rolle = () => {
			const block = v.lineBlockAt(v.state.doc.line(Math.min(Math.floor(ziel) + 1, v.state.doc.lines)).from);
			v.scrollDOM.scrollTop += v.documentTop + block.top + (ziel % 1) * block.height - v.scrollDOM.getBoundingClientRect().top;
		};
		// Höhen außerhalb des Sichtfelds sind geschätzt. Nach dem ersten Sprung sind sie gemessen.
		rolle();
		requestAnimationFrame(rolle);
	}

	/** Hebt Suchtreffer hervor und rollt zu dem in der Zeile. Null hebt nichts mehr hervor. */
	export function finde(fund: Fund | null) {
		const v = view;
		if (!v?.state.field(fundstellen, false)) return;
		const zeile = fund && v.state.doc.line(Math.min(fund.zeile + 1, v.state.doc.lines));
		const orte = fund ? [...v.state.doc.toString().matchAll(fund.muster)].slice(0, 1000) : [];
		const hier = zeile && orte.find((t) => t.index >= zeile.from && t.index <= zeile.to);
		const marken = orte.map((t) => Decoration.mark({ class: t === hier ? 'fund hier' : 'fund' }).range(t.index, t.index + t[0].length));
		v.dispatch({
			effects: [
				fundeSetzen.of(Decoration.set(marken)),
				...(zeile && v.scrollDOM.offsetParent ? [EditorView.scrollIntoView(hier?.index ?? zeile.from, { y: 'center' })] : [])
			]
		});
	}

	export const fokus = () => view?.focus();

	export const auswahl = () => view?.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to) ?? '';

	/** Dieselbe Werkzeugleiste, hier mit sichtbarem Markdown. */
	export function fuehreAus(a: Auftrag) {
		const v = view;
		if (!v) return;
		const LISTE = /^(?:[-+*] (?:\[[ xX]\] )?|\d+[.)] )?/;
		switch (a.art) {
			case 'zurueck': undo(v); break;
			case 'vor': redo(v); break;
			case 'zeichen': umschliessen({ fett: '**', kursiv: '*', durchgestrichen: '~~', codestueck: '`' }[a.wert])(v); break;
			case 'stil':
				if (a.wert === 'code') einfuegen(v, `\`\`\`\n${auswahl()}\n\`\`\``, !auswahl());
				else zeilenanfang(v, /^(?:#{1,6} )?/, () => (a.wert === 'text' ? '' : `${'#'.repeat(Number(a.wert[1]))} `));
				break;
			case 'liste': zeilenanfang(v, LISTE, (n) => ({ punkte: '- ', zahlen: `${n + 1}. `, aufgaben: '- [ ] ' })[a.wert]); break;
			case 'ausrichtung': {
				const { from, to } = v.state.selection.main;
				const { changes, marke } = textAusrichten(v.state.doc.toString(), from, to, a.wert);
				v.dispatch({ changes, selection: marke === undefined ? undefined : { anchor: marke }, userEvent: 'input' });
				break;
			}
			case 'zitat': zeilenanfang(v, /^(?:> )?/, () => '> '); break;
			case 'linie': einfuegen(v, '---', true); break;
			case 'verweis': einfuegen(v, `[${a.text || a.ziel}](${/[\s()]/.test(a.ziel) ? `<${a.ziel}>` : a.ziel})`); break;
			case 'bild': einfuegen(v, `![${a.text}](${/[\s()]/.test(a.ziel) ? `<${a.ziel}>` : a.ziel})`); break;
			case 'tabelle': {
				const reihe = (s: string) => `|${` ${s} |`.repeat(a.spalten)}`;
				einfuegen(v, [reihe(' '), reihe('---'), ...Array(a.zeilen - 1).fill(reihe(' '))].join('\n'), true);
				break;
			}
			case 'quelle':
				if (a.was === 'formel') einfuegen(v, a.gross ? `$$\n${a.quelle.trim()}\n$$` : `$${a.quelle.trim()}$`, a.gross);
				else einfuegen(v, a.was === 'diagramm' ? `\`\`\`mermaid\n${a.quelle.trim()}\n\`\`\`` : a.quelle, true);
				break;
			case 'fussnote': {
				const text = v.state.doc.toString();
				let n = 1;
				while (text.includes(`[^${n}]`)) n++;
				const hier = v.state.selection.main.to;
				const ende = `${text.endsWith('\n') ? '\n' : '\n\n'}[^${n}]: `;
				v.dispatch({
					changes: [{ from: hier, insert: `[^${n}]` }, { from: text.length, insert: ende }],
					selection: { anchor: text.length + `[^${n}]`.length + ende.length },
					scrollIntoView: true,
					userEvent: 'input'
				});
			}
		}
		v.focus();
	}
</script>

<div class="editor" bind:this={halter}></div>

<style>
	.editor {
		height: 100%;
		min-width: 0;
	}
	.editor :global(.cm-editor) {
		height: 100%;
		background: var(--color-bg);
		color: var(--color-text);
		font-size: 1rem;
	}
	.editor :global(.cm-editor.cm-focused) {
		outline: none;
	}
	.editor :global(.cm-scroller) {
		font-family: 'Atkinson Hyperlegible Mono Variable', monospace;
		line-height: 1.6;
	}
	.editor :global(.cm-content) {
		padding: var(--space-4) var(--space-3) 40vh;
		caret-color: var(--color-primary);
	}
	.editor :global(.cm-cursor) {
		border-left: 2px solid var(--color-primary);
	}
	.editor :global(.cm-gutters) {
		background: transparent;
		border: 0;
		color: var(--color-muted);
	}
	.editor :global(.cm-activeLine),
	.editor :global(.cm-activeLineGutter) {
		background: color-mix(in srgb, var(--color-surface) 55%, transparent);
	}
	.editor :global(.cm-editor .cm-scroller .cm-selectionLayer .cm-selectionBackground) {
		background: var(--color-selection) !important;
	}
	.editor :global(.cm-panels) {
		background: var(--color-surface);
		color: var(--color-text);
		border-color: var(--color-border);
	}
	.editor :global(.cm-tooltip.cm-tooltip-autocomplete) {
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-text);
		box-shadow: 0 6px 20px rgb(30 20 10 / 0.25);
	}
	.editor :global(.cm-tooltip.cm-tooltip-autocomplete > ul) {
		max-width: min(26rem, 90vw);
		font: 1rem/1.35 'Atkinson Hyperlegible', sans-serif;
	}
	.editor :global(.cm-tooltip.cm-tooltip-autocomplete > ul > li) {
		padding: var(--space-2) var(--space-3);
	}
	.editor :global(.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]) {
		background: var(--color-surface);
		color: var(--color-primary);
	}
	.editor :global(.cm-completionDetail) {
		color: var(--color-muted);
		font-size: 0.875rem;
		font-style: normal;
	}
	.editor :global(.cm-textfield),
	.editor :global(.cm-button) {
		background: var(--color-bg);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		font-size: 0.95rem;
	}
	@media (max-width: 800px), (max-width: 960px) and (max-height: 500px) and (pointer: coarse) {
		.editor :global(.cm-gutters) {
			display: none;
		}
	}
</style>
