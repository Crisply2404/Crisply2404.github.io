# Crisply2404 Personal Site

This context is a personal site whose homepage is a playable corridor. The corridor connects the site to writing and projects while showing temporary visitors as the same kind of ball used by the game that inspired the site.

## Language

**Game view**:
The homepage mode that renders the corridor, doors, local ball, and temporary visitor balls.
_Avoid_: game page, 3D mode

**List view**:
The homepage mode that lists Notes, Essays and Work from top to bottom using the same visual language as the Game view. Work expands its projects in place along a vertical guide sharing the Entrance ball's center axis. The guide extends from the Work row's center to the last project's center; the ball obscures it. Every title uses the same typography, row height and starting position. Height and opacity transition together. Entrance rows invert their colors on hover or keyboard focus. The header adds a GitHub profile icon beside the mode button.
_Avoid_: normal page, fallback page

**Work project**:
A project entrance listed under Work, configured in `src/site-projects.ts` from the corridor Doors in the Work group. Work contains 击鼓传字 at `/chuan-zi/`, Hockey at `/hockey/` and old bilibili at `/old-bilibili/`. Each project's source stays in its own repository. The site builds and publishes 击鼓传字 and Hockey; old bilibili is published by its own repository's GitHub Pages, so the site holds only its Door.

**Entrance ball**:
The single MONO TOWER player ball on a writing page or beside the List view entrance titles. It starts beside the page title and follows a newly hovered or focused entrance with an ease-out movement. Keyboard movement always uses W toward the top of the page, independently of Game view controls. Touch visitors drag from the ball, which follows their finger continuously along its path while preserving the initial grab offset. Releasing or canceling stops it at its current position. Reading, selecting text and ordinary page taps preserve its position. It pushes individual letters and responds to jumping and rotation. View rotation preserves its current screen center. A Cursor block pushes it and preserves its displaced position until the selected entrance changes. The Cursor spike breaks its outline into randomly sized arcs with different trajectories each time; when the spike moves away the ball respawns beside the nearest title. Its colors invert with the row and it remains visible in front of the page header. Scrolling preserves its position; a new page visit, browser refresh, back and forward restore the initial page arrangement.

**Page letter**:
An individual visible letter, Chinese character or other grapheme in the page text. It can move in any direction and rotate freely when pushed by the Entrance ball or another Page letter. Scrolling and resizing preserve displaced letters. Browser refresh, back and forward restore the initial page arrangement.

**Page play state**:
The ball position, selected entrance and individual letter positions belonging to one page address. Scrolling, resizing and changing the homepage mode preserve it. Browser refresh, back and forward restore the page's initial arrangement.

**View toggle hint**:
The animated hint underneath the homepage mode button that explains how to enter the List view. Its upward tip points to that button. It remains available until that visitor first uses the button.

**Game cursor**:
The original standard block with one spike on top, replacing the mouse cursor in the List view. The spike tip marks the pointer position. Its view rotates around its own center with the keyboard. Collision boundaries contain the projected geometry and both visible stroke widths. A moving block transfers its normal velocity to the ball with restitution 0.65 and keeps following the pointer. The ball continues moving and slows through friction. Cursor and ball share one compositing group, which inverts over highlighted rows while preserving white intersections between them. It is hidden for touch input and removed when leaving the List view.

**Corridor**:
A straight, extendable passage whose configured doors are the site's entrances.
_Avoid_: map, hub

**Door**:
A configured entrance that names a site area and has a side, position, path, and visual treatment.
_Avoid_: link card, portal

**Door graphic**:
A title drawn in the Relief SingleLine single-stroke font with the symbols' screen-space strokes, or a content symbol in the Door's plane. Notes and Essays keep the font's kerning at the same cap height, with only the initial letter capitalized. Titles remain readable from either side. Notes uses a notebook with an elastic band and a hanging ribbon bookmark; Essays represents informal personal writing with a continuous handwritten stroke. Symbols share their own screen-space stroke width, are centered, and fit within a 38 × 38 world-unit area inside the frame unless a Door sets a larger one. Symbol Doors have opaque interiors. A Door's interior occludes by depth like a block: it hides only the part of a ball that is behind it. A Door's two posts and lintel are solid, so a ball enters only between the posts. The drum Door uses its original favicon paths as its symbol alone. The Hockey Door shows the game's table from above as its symbol alone, in its portrait orientation: rounded edge, centre line, centre circle, a goal at each end and a puck, fitted to 48 units. The old bilibili Door shows a wireframe of the project's app icon as its symbol alone, without a title: the outline and counter of a bold rounded lowercase b, and a round sticker at its upper right holding an upright "old", fitted to 53 units.

**Control tutorial**:
The temporary animated game diagrams shown on a transparent foreground layer when entering the Game view. Desktop and mobile diagrams occupy the upper screen. Objects and input symbols remain opaque. Desktop diagrams demonstrate WASD movement in the selected control mode, adjacent mouse navigation, jumping, view rotation, three control modes and Enter to speak. Mobile diagrams use matching finger outlines with 1px borders to demonstrate a one-finger tap and two independent fingers for zoom and pan, alongside rotation, jumping and tapping one's ball to speak. Repeated loops finish with a fade and resource release.

**View gesture**:
Two fingers on the Game view canvas change orthographic zoom and camera position around their midpoint. Mobile zoom ranges from 1 to 3 and starts at 1.5. The complete local ball stays inside the screen during gestures, camera rotation and resize. Canvas gestures keep the mobile rotation and jump buttons at fixed screen positions and never generate navigation taps.

**Visitor ball**:
A temporary, uniformly styled ball representing one visitor currently in the Game view.
_Avoid_: user avatar, profile ball

**Height line**:
A vertical line of short dashes connecting an airborne Game view ball's center to the top of the first standard block below it. It appears only while the ball's lowest point is more than 1 world unit above that surface, so grounded balls look unchanged. Dashes and gaps each span 6 world units along the vertical, including round caps, and are counted upward from the surface. It uses the screen-space stroke and depth rules and applies to the local ball, Visitor balls and the Control tutorial's demonstration balls.
_Avoid_: shadow, ground marker

**Passage**:
A Door that moves the ball to another place on the same page without changing the address. It uses the original exit gate and fades the view in from black.
_Avoid_: portal, teleporter

**Zone**:
A place outside the Corridor that is more than a screen away from it and from every other Zone, reached only by a Passage or by falling. The Corridor stays what most visitors see; Zones are for visitors who go looking. Restarting returns the ball to the entry of the Zone it stands in.

**Tower zone**:
The plaza far below the back of the Corridor's start, reached by jumping off behind the spawn. Steps wind twice around a tower to its top, so the view has to be rotated to follow them. The last checkpoint touched is where the ball restarts.
_Avoid_: parkour level

**Co-op zone**:
A long island entered from the Tower zone's plaza. A Gate wall stands down and a Bridge appears only while a ball rests on one of their Plates, so one visitor cannot cross alone.

**Key**:
The item hidden behind the site name in the List view. It appears as the ball pushes the name's letters away and is picked up on contact. It is remembered in the browser and shown beside the site name afterwards.

**Key door**:
The Door at the end of the Corridor showing a keyhole. With the Key it is a Passage to the Well room; without it the door is a solid panel and the keyhole shakes when the ball touches it.

**Well room**:
A distant platform with a hole in its middle, reachable only through the Key door. The Height line under a ball above the hole is the only hint that something lies below.

**Secret garden**:
The room far below the Well room, and the only place drawn in Frutiger Aero instead of the MONO TOWER object model: grass floor, glossy white walls, two windows with curtains, sunlight and bubbles. Balls keep their size and physics and are drawn as glass marbles. The view whites out during the fall and clears on arrival.
_Avoid_: garden level, bonus room

**Speech bubble**:
A temporary message or message editor directly above its visitor ball. Only nearby visitors receive the message. New messages appear below earlier messages, which move upward smoothly. Each message expires independently. The editor opens and closes with an animated change in size and visibility; pressing outside it cancels the draft.

**Speech range**:
The maximum distance between visitor balls at which one visitor can receive and read another visitor's message.

**Presence lobby**:
The single temporary group in which Game view visitors exchange current ball positions.
_Avoid_: room history, visitor database

**Safety navigation graph**:
The walkable graph of safe floor, door approach areas, and explicitly configured future jump connections. A path exists only when every node and connection is safe.
_Avoid_: click path, auto route

**MONO TOWER object model**:
The reference vocabulary of standard blocks, spikes, strokes, gates, exit signs, checkpoints, contact markers, and player balls. The site's Corridor uses the configured entrances and player balls described in ADR 0004.
_Avoid_: simplified scene, decorative object

**Screen-space stroke**:
A line that keeps the same visible width for every direction and camera rotation at a given viewing scale.
_Avoid_: Three.js line, variable-width edge

**Navigation ripple**:
The temporary expanding ring displayed on exposed block surfaces after a reachable click in the Game view.

