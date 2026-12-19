# Hold My Hand

*A 3D narrative mystery about family, time, and learning when to let go.*

## About the Game

**Hold My Hand** is a browser-based 3D story adventure. After receiving a mysterious phone call, Igawa returns home and becomes caught in a night that keeps repeating. Explore the house, talk to his father, uncover hidden clues, and discover the truth behind the time loop before the night reaches 12:15 AM.

Your discoveries and decisions shape how the story ends.

## Features

- **3D house exploration** powered by Three.js.
- **Desktop and mobile controls** using pointer/touch interaction.
- **Keyboard movement** with WASD or the arrow keys.
- **Interactive objects and characters** to inspect, collect, and talk to.
- **Dialogue and choices** that influence the story.
- **Four clues to discover:** Key, Mythology, Letters, and Stopwatch.
- **Main Quest card** that tracks the current objective.
- **Time-loop mechanic:** when the night ends, time rewinds and clue progress resets.
- **Atmospheric audio** with procedural music and sound effects using the Web Audio API.
- **Story scenes and ending sequences** with distinct outcomes.
- **Pause, mute, and tutorial interfaces.**
- Optional GamePix SDK integration, with a safe fallback when the SDK is unavailable.

## How to Play

### Objective

Find all four clues in the house, help Dad when needed, and ultimately stay beside him until **12:15 AM**.

### Desktop

- Click the floor to move Igawa.
- Use **WASD** or the **Arrow Keys** to move.
- Click glowing furniture or Dad to inspect, interact, or talk.
- Select a dialogue choice, then use **Next** to continue.
- Press **Esc** to close the guide or open/close the pause menu as applicable.

### Mobile

- Tap the floor to move Igawa.
- Tap glowing furniture or Dad to interact.
- Tap dialogue choices to respond, then tap **Next** to continue.

### Finding the Clues

Discover these four clues:

1. **Key**
2. **Mythology**
3. **Letters**
4. **Stopwatch**

Use the **Main Quest** card to see your current objective and what to investigate next.

Once all four clues are found, go to Dad when he is in bed. Choose **Hold My Hand** and remain beside him until 12:15 AM. Moving away or leaving his side can break the hold.

**Watch the clock:** when the night ends, time rewinds and your clue progress resets. Use each loop to investigate further.

## Endings

There are four possible endings:

| Ending | Title |
|---|---|
| Bad Ending | **Missed Midnight** |
| Secret Ending | **Hold My Hand / Let Go** |
| Crazy Ending | **Trapped in 2026** |
| Clueless Ending | **Without a Clue** |

Your actions during the night and across repeated loops determine the outcome.

## Getting Started

### Requirements

- A modern web browser with WebGL support.
- An internet connection for the external CDN libraries and Google Fonts used by the page.
- A local web server for reliable testing.

No package installation or build step is required by the project as provided.

### Run Locally

1. Download or clone this repository.
2. Open a terminal in the project folder (the folder containing `index.html`).
3. Start a local HTTP server.

Using Python:

```bash
python -m http.server 8000
```

4. Open this address in your browser:

```text
http://localhost:8000
```

You can also use a local development server extension, such as Live Server in Visual Studio Code.

> Opening `index.html` directly with `file://` may cause browser resource-loading restrictions. Use a local HTTP server instead.

## Project Structure

```text
Hold_My_Hand/
├── index.html
├── game.js
├── style.css
├── cover-page.jpeg
├── game-background.jpg
├── favicon-hold-my-hand.png
├── icon-page (2).jpeg
├── mr.igawa.png
├── mr.zuka.png
└── bad-ending/
    ├── page-01.jpg
    ├── page-02.jpg
    ├── page-03.jpg
    ├── page-04.jpg
    ├── page-05.jpg
    ├── page-06.jpg
    ├── page-07.jpg
    └── page-08.jpg
```

### Main Files

- **`index.html`** — Game page structure, interface elements, and external library/SDK loading.
- **`game.js`** — Game logic, Three.js scene, player movement, interactions, dialogue, clues, time loop, audio, and endings.
- **`style.css`** — Layout, responsive styling, visual effects, overlays, animations, and interface appearance.
- **Image assets** — Cover art, character portraits, icons, and ending-story artwork.

## Technologies Used

| Technology | Purpose |
|---|---|
| HTML5 | Game page and interface structure |
| CSS3 | Styling, responsive layout, and animations |
| JavaScript | Game systems and interactions |
| Three.js (r128) | 3D rendering |
| Web Audio API | Procedural music and sound effects |
| Tailwind CSS (CDN) | Utility styling |
| Google Fonts | Cinzel and Inter typefaces |
| GamePix SDK (optional) | Platform integration and game events |

The project loads its external libraries through CDN script tags in `index.html`. A network connection is therefore needed for those dependencies unless the project is adapted to bundle them locally.

## Notes for Developers

- The game is designed to run in a web browser rather than requiring a native game-engine installation.
- The GamePix integration is optional; the code includes a safe wrapper so the game can still be tested without the SDK.
- Keep the filenames and relative paths of the image assets consistent with the references in the HTML, CSS, and JavaScript.
- Test both desktop and mobile layouts after changing interface or input code.
- The game uses browser audio, so sound may only start after the player interacts with the page.

## Credits

Created as the **Hold My Hand** game project.

---

*Explore the house. Follow the clues. Face midnight. And decide whether to hold on or let go.*
