-- Ersetzt Mermaid-Quelltext durch die fertigen Zeichnungen.
-- LAKRITZEL_DIAGRAMME zeigt auf eine JSON-Liste aus { quelle, bild }.
local datei = assert(io.open(os.getenv('LAKRITZEL_DIAGRAMME'), 'r'))
local bilder = {}
for _, d in ipairs(pandoc.json.decode(datei:read('a'), false)) do
  bilder[d.quelle] = d.bild
end
datei:close()

function CodeBlock(block)
  local bild = block.classes[1] == 'mermaid' and bilder[block.text]
  if not bild then return nil end
  -- Als gewöhnliches Bild, damit jede Vorlage die Größe wie bei anderen Bildern begrenzt.
  return {
    pandoc.RawBlock('latex', '\\begin{center}'),
    pandoc.Plain { pandoc.Image({}, bild) },
    pandoc.RawBlock('latex', '\\end{center}')
  }
end
