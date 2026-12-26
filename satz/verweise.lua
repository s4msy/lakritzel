-- Links zu anderen Notizen führen aus einem PDF heraus ins Leere. Dort bleibt nur ihr Text stehen.
function Link(link)
  local ziel = link.target:gsub('[?#].*$', ''):lower()
  if ziel:match('^%a[%w+.-]*:') or ziel:match('^//') or not ziel:match('%.md$') then return nil end
  return link.content
end
