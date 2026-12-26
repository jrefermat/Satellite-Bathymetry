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
| Collection | `COPERNICUS/S2_SR` (Sentinel-2 surface reflectance) |
| Date range | `filterDate('2023-01-01', '2023-12-31')` (end date is exclusive) |
| Scene filter | `CLOUDY_PIXEL_PERCENTAGE` below a slider value (0–20, default 5) |
| Composite | Per-pixel median |
| Water mask | Composite `SCL == 6`, applied to the depth output |
| Sampling / export resolution | 10 m |
| Study area | Lon -157.87 to -157.82, lat 21.27 to 21.31 |

There is no per-pixel cloud mask; only whole scenes are filtered.

## Methodology & Math
**Band ratio** (B2 = blue, B3 = green; each floored at 0.0001; values are the collection's scaled integers):

$$X = \frac{\ln(1000 \cdot B2)}{\ln(1000 \cdot B3)}$$

**Calibration:** an ordinary least-squares line fitted on the training points, `depth = m * X + c`.

**Reference points:** 100 random points in the study area. Each depth is `(point_id mod max_depth) + 1`, where `max_depth` is the "Max Viz Depth" slider (5–30, default 15). These values are unrelated to the seafloor.

**Validation:** random split of about 80/20; RMSE (metres) is computed on test points that fall on unmasked water.

## Limitations & Caveats
- **Synthetic ground truth:** the slope, intercept, RMSE and depth values are not physically meaningful until real soundings are used.
- The depth slider changes the calibration data, not only the colour scale.
- No atmospheric refinement, sun-glint, tide or bottom-type correction.
- Optical depth retrieval only works in clear, shallow water.
- `COPERNICUS/S2_SR` is superseded by `COPERNICUS/S2_SR_HARMONIZED`.

## Reproducibility & Stack
1. Open the [Earth Engine Code Editor](https://code.earthengine.google.com/) (requires an Earth Engine account).
2. Paste in [`src/app.js`](src/app.js) and click **Run**.

Stack: JavaScript, Google Earth Engine API (`ui` widgets, charts, GeoTIFF export to Drive).

## License
[MIT](LICENSE)
