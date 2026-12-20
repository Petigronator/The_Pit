# The Pit

This project was done during an AI coding course. It is a browser-based 3D first-person arena game: you fight one computer opponent in a closed pit, using the keyboard to move, turn, and shoot.

## About the project

The Pit is a small playable game built as a course exercise in AI-assisted software development. The page runs in the browser with HTML, CSS, and JavaScript. Three.js draws the 3D arena, lighting, and characters. No install or build step is required beyond a local web server.

The goal of the bout is simple: reduce the rival's health to zero before the rival reduces yours.

## How to play

From this folder, start a local server. A server is needed because the game loads Three.js as a JavaScript module.

```powershell
python -m http.server 8080
```

Then open [http://localhost:8080](http://localhost:8080) and choose **Enter the arena**.

### Controls

- **Arrow up / down**: walk forward and back
- **Arrow left / right**: turn left and right
- **Space**: fire

## Features

- First-person view inside a walled 3D arena
- One computer-controlled opponent that moves, takes cover, and shoots
- Arrow-key movement and turning
- Space bar shooting with hit feedback
- Health bars for both fighters
- Win and loss screens, with a rematch option

## Project files

- `index.html` — page structure, start screen, and in-game HUD
- `css/style.css` — layout and visual style
- `js/game.js` — arena, player controls, opponent behavior, and combat
- `README.md` — project notes

## Course context

This repository is part of a growing set of projects from the AI coding course. Each project is kept separately so the work can be reviewed, replayed, and extended later.
