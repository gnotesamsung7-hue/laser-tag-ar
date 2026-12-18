# Predator Scope – Drone Simulator Guide

This folder lets you fly the Scout drone sentry on your computer with MuJoCo. MuJoCo is a free robot simulator. It works without an NVIDIA graphics card.

The drone body is your own 3D scan of your drone, made lighter for the simulator.

## What's in this folder

- **drone.xml**: the Scout drone alone, on a floor.
- **portal_table.xml**: a table with the printed PORTAL A marker, the glowing rift, and the drone above it.
- **fly_drone.py**: makes the drone take off, hover and turn its turret.
- **drone.urdf**: the same drone in the URDF robot format, for other simulators later.
- **meshes/**: the 3D shapes. Keep this folder next to the files above.
- **previews/**: pictures of what you should see.

## What you need

- Your personal laptop. Don't install this on the XP laptop.
- About 300 MB of free space.
- Internet, the first time only.

## Getting started (one time)

1. Install Python. Go to **python.org**, tap **Downloads**, then download Python for Windows. Python is the program that runs the simulator.
2. Open the installer. Tick **Add python.exe to PATH** at the bottom. Then click **Install Now**.
3. Open the **Start** menu and type **cmd**. Open **Command Prompt**.
4. Type this line and press Enter:

   ```
   pip install mujoco numpy
   ```

   Wait until you see **Successfully installed**.

5. Download this repo from GitHub: on the repo page, click **Code**, then **Download ZIP**. Unzip it.

## Fly the drone

1. In File Explorer, open the unzipped folder, then the **sim** folder.
2. Click the address bar at the top, type **cmd**, and press Enter. A Command Prompt opens in this folder.
3. Type this and press Enter:

   ```
   python fly_drone.py
   ```

4. A window opens. The drone lifts up, hovers and sweeps its turret left and right.

To see the portal table scene, type this instead:

```
python fly_drone.py portal_table.xml
```

In the window:

- Drag with the left mouse button to turn the view.
- Scroll to zoom.
- Double-click the drone to follow it.
- Close the window to stop.

## Check it without a window

Type this to run a quick test:

```
python fly_drone.py --test
```

You should see the drone's weight (about 140 g), the height it holds, and how far the turret turned.

## Using Isaac Sim later

Isaac Sim needs an NVIDIA RTX graphics card. If you get one, or rent a cloud computer with one, you can open **drone.urdf** there:

1. In Isaac Sim, click **File**, then **Import**, then pick **drone.urdf**.
2. Turn **Fix Base** off, because the drone flies.
3. Import, then add a ground plane: **Create**, **Physics**, **Ground Plane**.

## If something goes wrong

- If **pip** is "not recognized", Python wasn't added to PATH. Run the Python installer again, pick **Modify**, and tick **Add Python to environment variables**.
- If you see "No such file", make sure the Command Prompt is open in the **sim** folder.
- If the window says it can't find **drone_body.stl**, the **meshes** folder must sit next to the .xml files.
- If the window opens but stays black, update your graphics driver, then try again.
- If the drone falls over, close the window and run it again. The test starts from the same spot each time.

## Version

Predator Scope 1.3.0 · December 2026
