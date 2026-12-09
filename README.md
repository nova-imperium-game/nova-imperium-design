# Nova Imperium – Design & Anforderungen

Dieses Repo ist der Ort für **Anforderungen und Designstudien** zu [Nova Imperium](https://github.com/nova-imperium-game/nova-imperium). Es enthält bewusst keinen Spielcode und keine CI-Workflows, damit Designarbeit die Runner des Hauptrepos nicht blockiert.

## V3 liegt in nova-polis

Alles zu V3 (Konzept, Oberflächenstudie, ihre Anforderungs-Issues) liegt seit dem 9. Dezember 2026 in [nova-polis](https://github.com/nova-imperium-game/nova-polis). Die Studie war hier auf dem Branch `claude/project-thread-tvd4dw` (Commit `e0b233a`); sie wurde nach nova-polis importiert, die Issues #1 und #3 bis #28 wurden dorthin übertragen; der Branch wird nicht mehr gebraucht.

## So arbeiten wir

1. **Anforderungen sind Issues.** Jede Anforderung bekommt ein Issue mit dem Label `anforderung`.
2. **Designstudien sind klickbare Claude-Artifact-Seiten.** Der Link zur Studie steht im zugehörigen Issue (Label `designstudie`). Feedback und Varianten werden im Issue besprochen.
3. **Entscheidungen wandern ins OKF.** Sobald eine Studie angenommen ist, setzen wir das Label `entschieden`, übernehmen das Ergebnis ins OKF des Hauptrepos (`okf/`, Einstieg `okf/index.md`, offene Punkte `okf/open-points.md`) und schließen das Issue mit Verweis darauf.

Es gibt kein Project-Board. Den Stand zeigen allein die Issues und ihre Labels: offene Issues mit `anforderung` oder `designstudie` sind in Arbeit, Issues mit `entschieden` sind abgeschlossen.

## Labels

| Label | Bedeutung |
|---|---|
| `anforderung` | Beschreibt, was das Spiel können oder wie es wirken soll |
| `designstudie` | Klickbare Studie oder Entwurf, Link im Issue |
| `entschieden` | Entscheidung getroffen und ins OKF übernommen |

## Sprache

Texte und Diskussionen auf Deutsch.
