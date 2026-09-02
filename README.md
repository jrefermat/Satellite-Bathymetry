# [Satellite-Derived Bathymetry (SDB)](https://natural-night-506114-p9.projects.earthengine.app/view/sdbathymetry) Web Application in Google Earth Engine

An interactive Google Earth Engine (GEE) web application for mapping shallow coastal bathymetry using Sentinel-2 L2A satellite imagery and the Stumpf log-ratio band model.

## Features
- **Sentinel-2 Surface Reflectance Composite:** Cloud-filtered median compositing over coastal areas.
- **Dynamic Stumpf Band-Ratio Model:** Empirical log-ratio calibration (B2/B3) for depth estimation.
- **Model Validation:** 80/20 train/test split computing Root Mean Square Error (RMSE) in real time.
- **Interactive Tools:**
  - **Pixel Inspector:** Click any water pixel to view latitude, longitude, and depth values.
  - **Transect Profiler:** Draw a line across the map to generate a 2D cross-section depth profile.
  - **Regression Chart Modal:** Interactive pop-out view of model calibration.
- **Export Options:** Direct one-click GeoTIFF export to Google Drive.

## How to Run
1. Open the [Google Earth Engine Code Editor](https://code.earthengine.google.com/).
2. Copy the contents of `app.js` into the Code Editor.
3. Click **Run**.
