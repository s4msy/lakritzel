-- `::: center`, `::: right` und `::: left` richten auch im PDF aus. Von selbst lässt Pandoc solche Blöcke unverändert.
-- Bewusst ohne die Umgebungen center und flushright: Sie fügen zusätzlichen Abstand ein.
local befehle = { center = '\\centering', right = '\\raggedleft', left = '\\raggedright' }

function Div(div)
  local befehl = #div.classes == 1 and befehle[div.classes[1]]
  if not befehl or not FORMAT:match('latex') then return nil end
  local auf = '\\begingroup' .. befehl
    -- KOMA-Klassen setzen Überschriften sonst immer links, Abbildungen stehen sonst immer mittig.
    .. '\\def\\raggedsection{' .. befehl .. '}'
    .. (befehl == '\\centering' and '' or '\\let\\centering' .. befehl)
  local inhalt = pandoc.List { pandoc.RawBlock('latex', auf) }
  inhalt:extend(div.content)
  inhalt:insert(pandoc.RawBlock('latex', '\\par\\endgroup'))
  return inhalt
end
