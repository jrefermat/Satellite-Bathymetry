# Honolulu Shallow Coastal Bathymetry

A Google Earth Engine prototype that estimates shallow-water depth off Honolulu from Sentinel-2 imagery with a Stumpf log-ratio model. **[Live app](https://natural-night-506114-p9.projects.earthengine.app/view/sdbathymetry)**

> **Note:** calibration and validation currently use synthetic depth values, not measured soundings. The map shows the method, not true depths. Do not use it for navigation.

## Visual Preview
<!-- Add assets/preview.gif, then uncomment: ![App Preview](assets/preview.gif) -->
_Preview coming soon. See the live app above._

## Problem & Objective
Ship- and aircraft-based depth surveys are costly. This project explores how far free optical satellite imagery can go toward mapping shallow coastal depth, as an interactive end-to-end workflow: composite, calibrate, validate, inspect and export.

## Data Source & Preprocessing
| Item | Value in code |
| :--- | :--- |
| Collection | `COPERNICUS/S2_SR_HARMONIZED` (Sentinel-2 surface reflectance) |
| Date range | Calendar year 2023 |
| Scene filter | `CLOUDY_PIXEL_PERCENTAGE` below a slider value (0–20, default 5) |
| Composite | Per-pixel median |
| Water mask | Composite `SCL == 6`, applied to the depth output |
| Sampling / export resolution | 10 m |
| Study area | Lon -157.87 to -157.82, lat 21.27 to 21.31 |

Cloud shadow, cloud and cirrus pixels (`SCL` 3, 8, 9, 10) are removed before compositing.

## Methodology & Math
**Band ratio** (B2 = blue, B3 = green; each floored at 0.0001; values are the collection's scaled integers):

$$X = \frac{\ln(1000 \cdot B2)}{\ln(1000 \cdot B3)}$$

**Calibration:** an ordinary least-squares line fitted on the training points, `depth = m * X + c`.

**Reference points:** set `DEPTH_ASSET` in the code to use measured depths from the [2013 USACE Oahu topobathy lidar DEM](https://www.fisheries.noaa.gov/inport/item/65476) (1 m, local mean sea level), averaged to 10 m and limited to 0.5-15 m. With it empty, the app falls back to synthetic placeholder depths.

**Validation:** random split of about 80/20; RMSE (metres) is computed on test points that fall on unmasked water.

## Limitations & Caveats
- **Synthetic ground truth:** the slope, intercept, RMSE and depth values are not physically meaningful until real soundings are used.
- The depth slider changes the calibration data, not only the colour scale.
- No atmospheric refinement, sun-glint, tide or bottom-type correction.
- Optical depth retrieval only works in clear, shallow water.
- Lidar (2013) and imagery (2023) are ten years apart.
- A random point split can understate error, because neighbouring points are similar.

## Reproducibility & Stack
1. Open the [Earth Engine Code Editor](https://code.earthengine.google.com/) (requires an Earth Engine account).
2. Paste in [`src/app.js`](src/app.js) and click **Run**.

Stack: JavaScript, Google Earth Engine API (`ui` widgets, charts, GeoTIFF export to Drive).

## License
[MIT](LICENSE)
