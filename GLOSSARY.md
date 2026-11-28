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
A straight, extendable passage whose configured doors are the site's entrances. A spiked block floats opposite each door except the Hockey door, opposite which stands the Hidden door, and Corridor scenery floats around it.
_Avoid_: map, hub

**Corridor scenery**:
The loose fragments floating beside the Corridor, placed only where no Door's Line of sight reaches and rearranged every week.

**Hidden door**:
A Door with a blank leaf whose near side is absent until the ball comes within 60 of it; it then grows out of the floor and opens like any Door, and sinks back once shut and left. One stands opposite the Hockey door on the Corridor, one on the east edge of the Tower zone plaza; they are the two ends of the Dark path.
_Avoid_: secret passage, easter egg

**Dark path**:
The Room behind the Hidden doors: a one-cell-wide path winding west and down eight levels, lit only within 240 of the ball and fading to black beyond, so neither its course nor its end can be seen ahead. Falling off returns the ball to the last cell it stood on.

**Door**:
An opening in the wall between two Rooms, standing in both of them. Its leaf (panel and symbol) swings open on one post as the ball comes near in front of the opening on the proper side, closes gradually once the ball leaves that front area, and is solid at every angle; a leaf that would swing into the ball waits until the ball moves away. Passing beside a Door does not open it. A site Door also names a site area with a side, position, path and visual treatment; behind it lies a Page sheet.
_Avoid_: link card, portal, teleporter

**Door graphic**:
A content symbol in the Door's plane; Doors carry no titles, since each Page sheet shows its page's name. Notes uses a notebook with an elastic band and a hanging ribbon bookmark; Essays represents informal personal writing with a continuous handwritten stroke. Symbols share their own screen-space stroke width, are centered, and fit within a 38 × 38 world-unit area inside the frame unless a Door sets a larger one. Symbol Doors have opaque interiors. A Door's interior occludes by depth like a block: it hides only the part of a ball that is behind it. A Door's two posts and lintel are solid, so a ball enters only between the posts. The drum Door uses its original favicon paths as its symbol alone. The Hockey Door shows the game's table from above as its symbol alone, in its portrait orientation: rounded edge, centre line, centre circle, a goal at each end and a puck, fitted to 48 units. The old bilibili Door shows a wireframe of the project's app icon as its symbol alone, without a title: the outline and counter of a bold rounded lowercase b, and a round sticker at its upper right holding an upright "old", fitted to 53 units.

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

**Room**:
One side of a Door: the outdoors (Corridor and Tower zone), the Well room, the Co-op zone, the Dark path, or the Page sheet behind a site Door. The ball's Room is drawn in full (the Dark path only within its light); a Room behind an open Door is drawn only within the Line of sight.

**Line of sight**:
The part of the Room behind an open Door that the ball can see: beyond the Door's threshold and between the two sight lines from the ball through the edges of the opening, which open up continuously to lie along the wall as the ball reaches the Door's plane. All three edges are taken on screen, so nothing seen through the Door crosses the threshold or the Sight guides in the picture. It starts as a narrow strip straight ahead, widens as the ball approaches, is half of each Room in the doorway, and narrows again behind the ball after it passes. A ball beside the opening that has crossed the Door's plane sees nothing through it. Nothing outside it is drawn.
_Avoid_: transition, fade, wipe

**Sight guide**:
The two dashed lines on the floor that continue a Line of sight's edges from the Door's posts into the other Room, showing where the visible part ends. In the doorway they lie along the threshold.

**Page card**:
The card in the Room behind a site Door, projected upward like a projector from the floor's edge farthest from the Door, parallel to and facing the Door. It unfolds while the Room is in sight and folds away otherwise, and it is opaque: whatever lies behind it is hidden. Notes and Essays show their page name and article titles; each project shows a drawn impression of the project with its name inside. Once the ball has walked deep enough toward it, the view turns to face the card, fills the screen with it and the real page replaces it.
_Avoid_: page sheet, preview, screenshot

**Zone**:
A place outside the Corridor that most visitors never see: more than a screen away, or behind a Door. It is reached by a Door or by falling, and left the same ways; falling out of the Tower zone or the Secret garden drops the ball back onto the Corridor's start. Restarting returns the ball to the entry of the Zone it stands in.

**Tower zone**:
The plaza far below the back of the Corridor's start, reached by jumping off behind the spawn. The Parkour route starts at its west edge, the Door to the Co-op zone stands on it, and a Hidden door on its east edge leads back up the Dark path.
_Avoid_: parkour level

**Parkour route**:
The course of single jumps running west from the Tower zone's plaza, across a bar of spikes, up a diagonal of pads and twice around a pillar to the Summit. It lies too far from the Corridor to be reached by falling from it. Every step is a real jump checked by the physics tests. The last checkpoint touched is where the ball restarts.

**Summit**:
The top of the Parkour route's pillar, holding only the floating Key and no text. Once the ball has stood there, restarting returns it to the Summit and falling off drops it onto the Corridor's start.

**Co-op zone**:
A long island behind the Door on the Tower zone's plaza that shows two balls. A Gate wall stands down and a Bridge appears only while a ball rests on one of their Plates, so one visitor cannot cross alone.

**Key**:
The item that opens the Key door. One waits behind the site name in the List view, appearing as the ball pushes the name's letters away; another floats on the Summit. Either is picked up on contact, remembered in the browser and shown beside the site name afterwards.

**Key door**:
The Door at the end of the Corridor showing a keyhole. With the Key it opens onto the Well room; without it the leaf stays shut and solid, and the keyhole shakes when the ball touches it.

**Well room**:
The Room behind the Key door: a platform with a hole in its middle. The Height line under a ball above the hole is the only hint that something lies below.

**Secret garden**:
The room far below the Well room, and the only place drawn as a lit diorama instead of the MONO TOWER object model: a cottage cut open toward the camera on a floating block of earth, with windows, gingham curtains, sunlight through the west window and a tilt-shift blur. Every ball keeps its size and physics and is drawn as white marble. The view whites out during the fall and clears on arrival.
_Avoid_: garden level, bonus room

**Keepsake**:
One of the three things in the Secret garden: a letter, a box of memories and a guestbook. Rolling the ball beside one opens its page. Their content lives only on the presence server, which releases it only to a connection it watched walk through the Key door, stand in the Well room, fall and land in the garden.
_Avoid_: easter egg, unlockable

**Ball stick**:
On touch screens, a drag that starts on one's own ball: the ball rolls toward where the finger moves on screen, faster the farther it goes, and stops on release.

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

