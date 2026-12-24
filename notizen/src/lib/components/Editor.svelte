<script lang="ts">
	import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
	import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
	import { languages } from '@codemirror/language-data';
	import { EditorSelection, EditorState } from '@codemirror/state';
	import { EditorView, keymap } from '@codemirror/view';
	import { tags as t } from '@lezer/highlight';
	import { basicSetup } from 'codemirror';
	import { onMount } from 'svelte';

	let {
		beiAenderung,
		beiSpeichern,
		beiScroll
	}: {
		beiAenderung: (text: string) => void;
		beiSpeichern: () => void;
		beiScroll: (zeile: number) => void;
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

	const erweiterungen = [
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
			if (u.docChanged && !still) beiAenderung(u.state.doc.toString());
		}),
		EditorView.domEventHandlers({
			scroll: (_, v) => {
				const block = v.lineBlockAtHeight(v.scrollDOM.scrollTop);
				beiScroll(v.state.doc.lineAt(block.from).number - 1);
			}
		}),
		EditorState.phrases.of({
			Find: 'Suchen', Replace: 'Ersetzen', next: 'weiter', previous: 'zurück', all: 'alle',
			'match case': 'Groß/klein', regexp: 'Regex', 'by word': 'ganzes Wort',
			replace: 'ersetzen', 'replace all': 'alle ersetzen', close: 'schließen'
		})
	];

	onMount(() => {
		view = new EditorView({ parent: halter });
		return () => view?.destroy();
	});

	/** Lädt eine andere Notiz, mit frischer Rückgängig-Liste. */
	export function laden(text: string) {
		view?.setState(EditorState.create({ doc: text, extensions: erweiterungen }));
		view?.scrollDOM.scrollTo(0, 0);
	}

	/** Übernimmt eine neuere Fassung derselben Notiz und hält den Cursor. */
	export function aktualisieren(text: string) {
		if (!view) return;
		still = true;
		const pos = Math.min(view.state.selection.main.head, text.length);
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: pos } });
		still = false;
	}

	export function fokus() {
		view?.focus();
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
	.editor :global(.cm-textfield),
	.editor :global(.cm-button) {
		background: var(--color-bg);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		font-size: 0.95rem;
	}
	@media (max-width: 800px) {
		.editor :global(.cm-gutters) {
			display: none;
		}
	}
</style>
