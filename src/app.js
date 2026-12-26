// =========================================================
// 1. CLEAR DEFAULT INTERFACE & SETUP APP LAYOUT
// =========================================================
ui.root.clear(); // Clear standard Earth Engine UI

var mapPanel = ui.Map();
mapPanel.style().set('cursor', 'crosshair');
mapPanel.setOptions('HYBRID');

var sidebar = ui.Panel({
  style: {width: '360px', padding: '15px'}
});

// Create split panel layout (Sidebar on left, Map on right)
var splitPanel = ui.SplitPanel({
  firstPanel: sidebar,
  secondPanel: mapPanel,
  orientation: 'horizontal',
  wipe: false
});
ui.root.add(splitPanel);

// Measured depths: upload a lidar GeoTIFF as an Earth Engine asset and paste its ID here.
// Leave empty to use the synthetic placeholder points.
var DEPTH_ASSET = '';
var CAL_MAX_DEPTH = 15; // metres

// Set initial study location (Oahu, Hawaii)
var defaultAOI = ee.Geometry.Polygon([[
  [-157.87, 21.27], [-157.87, 21.31], 
  [-157.82, 21.31], [-157.82, 21.27]
]]);
mapPanel.centerObject(defaultAOI, 13);

// Enable drawing tools on map for cross-section line profiler
var drawingTools = mapPanel.drawingTools();
drawingTools.setShown(true);
drawingTools.setDrawModes(['line']);

// =========================================================
// 2. BUILD SIDEBAR CONTROLS & CONTAINERS
// =========================================================
sidebar.add(ui.Label({
  value: 'Satellite Bathymetry Tool',
  style: {fontSize: '20px', fontWeight: 'bold', color: '#1B365D'}
}));

sidebar.add(ui.Label('Empirical band-ratio bathymetry model (Stumpf algorithm) using Sentinel-2 L2A imagery.'));
sidebar.add(ui.Label('--------------------------------------------------'));

// Slider: Cloud Cover Filter
sidebar.add(ui.Label('Max Cloud Cover (%):', {fontWeight: 'bold'}));
var cloudSlider = ui.Slider({
  min: 0,
  max: 20,
  value: 5,
  step: 1,
  style: {width: '280px'}
});
sidebar.add(cloudSlider);

// Slider: Max Visualization Depth
sidebar.add(ui.Label('Max Viz Depth (meters):', {fontWeight: 'bold'}));
var depthSlider = ui.Slider({
  min: 5,
  max: 30,
  value: 15,
  step: 1,
  style: {width: '280px'}
});
sidebar.add(depthSlider);

// UI Containers for dynamic outputs
var statsContainer = ui.Panel();
sidebar.add(statsContainer);

var inspectorContainer = ui.Panel();
sidebar.add(inspectorContainer);

var chartContainer = ui.Panel();
sidebar.add(chartContainer);

var profilerContainer = ui.Panel();
sidebar.add(profilerContainer);

var exportContainer = ui.Panel();
sidebar.add(exportContainer);

// =========================================================
// 3. MAIN PROCESSING, CALIBRATION & VALIDATION FUNCTION
// =========================================================
function runBathymetry() {
  mapPanel.layers().reset();
  statsContainer.clear();
  inspectorContainer.clear();
  chartContainer.clear();
  profilerContainer.clear();
  exportContainer.clear();
  drawingTools.clear();

  var cloudMax = cloudSlider.getValue();
  var maxDepthVal = depthSlider.getValue();

  // 1. Reference points with a random column for the 80/20 train/test split
  var samples;
  if (DEPTH_ASSET) {
    // Lidar elevation (m, positive up, local mean sea level) averaged to 10 m.
    // Depth is positive down. Keeps 0.5 m to CAL_MAX_DEPTH.
    var depthRef = ee.Image(DEPTH_ASSET).select(0)
      .reduceResolution({reducer: ee.Reducer.mean(), maxPixels: 1024})
      .reproject({crs: 'EPSG:32604', scale: 10})
      .multiply(-1)
      .rename('depth_m');
    depthRef = depthRef.updateMask(depthRef.gte(0.5).and(depthRef.lte(CAL_MAX_DEPTH)));
    samples = depthRef.sample({
      region: defaultAOI, scale: 10, numPixels: 3000, seed: 42, geometries: true
    });
  } else {
    // Placeholder only: these depths are synthetic
    samples = ee.FeatureCollection.randomPoints(defaultAOI, 100)
      .map(function(feat) {
        var numericId = ee.Number.parse(feat.id());
        return feat.set('depth_m', numericId.mod(maxDepthVal).add(1));
      });
  }
  var groundTruthPoints = samples.randomColumn('random', 42);

  var trainPoints = groundTruthPoints.filter(ee.Filter.lt('random', 0.8));
  var testPoints = groundTruthPoints.filter(ee.Filter.gte('random', 0.8));

  // 2. Load & Composite Sentinel-2 Surface Reflectance
  var baseImg = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(defaultAOI)
    .filterDate('2023-01-01', '2024-01-01')
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', cloudMax))
    .map(function(img) {
      var scl = img.select('SCL');
      // Remove cloud shadow (3), cloud (8, 9) and cirrus (10) pixels
      return img.updateMask(scl.neq(3).and(scl.neq(8)).and(scl.neq(9)).and(scl.neq(10)));
    })
    .median()
    .clip(defaultAOI);

  // 3. Compute Stumpf Log-Ratio Index
  var blue = baseImg.select('B2').max(0.0001);
  var green = baseImg.select('B3').max(0.0001);
  var stumpfIndex = blue.multiply(1000).log()
    .divide(green.multiply(1000).log())
    .rename('stumpf_index');

  // 4. Sample Index at Training Points
  var trainSamples = stumpfIndex.sampleRegions({
    collection: trainPoints,
    properties: ['depth_m'],
    scale: 10
  });

  // 5. Fit Linear Calibration Model (y = m*x + c) using Train Data Only
  var linearFit = trainSamples.reduceColumns({
    reducer: ee.Reducer.linearFit(),
    selectors: ['stumpf_index', 'depth_m']
  });

  var slope = ee.Number(linearFit.get('scale'));
  var intercept = ee.Number(linearFit.get('offset'));

  var absoluteDepth = stumpfIndex.multiply(slope).add(intercept);
  var waterMask = baseImg.select('SCL').eq(6); // Mask out non-water
  var finalDepth = absoluteDepth.updateMask(waterMask).rename('Depth_m');

  // 6. Compute Validation Error Metrics (RMSE on 20% Test Points)
  var testSamples = finalDepth.sampleRegions({
    collection: testPoints,
    properties: ['depth_m'],
    scale: 10
  });

  var errorFC = testSamples.map(function(f) {
    var diff = ee.Number(f.get('Depth_m')).subtract(ee.Number(f.get('depth_m')));
    return f.set('sq_error', diff.pow(2));
  });

  var meanSqError = ee.Number(errorFC.reduceColumns(ee.Reducer.mean(), ['sq_error']).get('mean'));
  var rmse = meanSqError.sqrt();

  // Display RMSE Readout in Sidebar
  rmse.evaluate(function(rmseVal) {
    statsContainer.add(ui.Panel({
      widgets: [
        ui.Label(DEPTH_ASSET ? 'Validation vs. lidar (test split):' : 'SYNTHETIC depths, not a real accuracy:', {fontWeight: 'bold', fontSize: '12px'}),
        ui.Label('RMSE: ' + (rmseVal ? rmseVal.toFixed(2) : 'N/A') + ' meters', {color: '#D32F2F', fontWeight: 'bold'})
      ],
      style: {backgroundColor: '#F5F5F5', padding: '8px', margin: '5px 0px'}
    }));
  });

  // 7. Display Map Layers
  mapPanel.addLayer(baseImg, {bands: ['B4', 'B3', 'B2'], max: 1500}, 'RGB Composite');
  mapPanel.addLayer(finalDepth, {
    min: 0, 
    max: maxDepthVal, 
    palette: ['00008b', '0000ff', '00ffff', 'ffff00', 'ff0000']
  }, 'Calculated Depth (m)');
  mapPanel.addLayer(trainPoints, {color: 'white'}, 'Train Points (80%)');
  mapPanel.addLayer(testPoints, {color: 'red'}, 'Test Points (20%)');

  // 8. MAP CLICK INSPECTOR (Defined inside runBathymetry where finalDepth exists)
  inspectorContainer.add(ui.Label('Click Map to Inspect Pixel Depth 📍', {
    fontWeight: 'bold', 
    fontSize: '12px',
    margin: '10px 0px 5px 0px'
  }));

  mapPanel.onClick(function(coords) {
    inspectorContainer.clear();
    inspectorContainer.add(ui.Label('Click Map to Inspect Pixel Depth 📍', {
      fontWeight: 'bold', 
      fontSize: '12px',
      margin: '10px 0px 5px 0px'
    }));
    
    var loadingLabel = ui.Label('Querying depth at point...', {
      fontStyle: 'italic', 
      color: '#666'
    });
    inspectorContainer.add(loadingLabel);

    var clickPoint = ee.Geometry.Point([coords.lon, coords.lat]);

    var sampledDict = finalDepth.reduceRegion({
      reducer: ee.Reducer.first(),
      geometry: clickPoint,
      scale: 10
    });

    sampledDict.evaluate(function(result) {
      inspectorContainer.remove(loadingLabel);

      var depthVal = result ? result['Depth_m'] : null;

      if (depthVal !== null && depthVal !== undefined) {
        inspectorContainer.add(ui.Panel({
          widgets: [
            ui.Label('Lat: ' + coords.lat.toFixed(5) + ' | Lon: ' + coords.lon.toFixed(5), {fontSize: '10px', color: '#555'}),
            ui.Label('Water Depth: ' + depthVal.toFixed(2) + ' m', {
              fontSize: '14px', 
              fontWeight: 'bold', 
              color: '#00008b'
            })
          ],
          style: {
            backgroundColor: '#EBF3FA', 
            padding: '8px', 
            border: '1px solid #1B365D',
            margin: '5px 0px'
          }
        }));
      } else {
        inspectorContainer.add(ui.Label('No depth data available (Land or Masked Area)', {
          color: '#D32F2F', 
          fontSize: '11px',
          margin: '5px 0px'
        }));
      }
    });
  });

  // 9. BUILD SCATTER CHART & POP-OUT MODAL
  function getChartOptions(isModal) {
    return {
      title: 'Model Calibration (Train Data)',
      titleTextStyle: {fontSize: isModal ? 16 : 12, bold: true, color: '#1B365D'},
      hAxis: {
        title: 'Stumpf Ratio Index',
        titleTextStyle: {fontSize: isModal ? 12 : 10, bold: true},
        gridlines: {color: '#E0E0E0'}
      },
      vAxis: {
        title: 'Ground-Truth Depth (m)',
        titleTextStyle: {fontSize: isModal ? 12 : 10, bold: true},
        gridlines: {color: '#E0E0E0'}
      },
      pointSize: isModal ? 6 : 4,
      colors: ['#1f77b4'],
      backgroundColor: '#FAFAFA',
      chartArea: {
        left: isModal ? 60 : 45,
        top: isModal ? 40 : 30,
        width: isModal ? '85%' : '80%',
        height: isModal ? '75%' : '65%'
      },
      trendlines: {
        0: {
          type: 'linear',
          color: '#d62728',
          lineWidth: isModal ? 3 : 2,
          opacity: 0.85,
          showR2: true,
          visibleInLegend: true
        }
      },
      legend: {position: 'bottom'}
    };
  }

  var scatterChart = ui.Chart.feature.byFeature({
    features: trainSamples,
    xProperty: 'stumpf_index',
    yProperties: ['depth_m']
  })
  .setChartType('ScatterChart')
  .setOptions(getChartOptions(false));

  scatterChart.style().set({
    height: '240px',
    width: '300px',
    margin: '5px 0px'
  });

  chartContainer.add(ui.Label('Click chart to enlarge 🔍', {
    fontSize: '11px', 
    color: '#666', 
    margin: '0px'
  }));

  scatterChart.onClick(function() {
    var modalChart = ui.Chart.feature.byFeature({
      features: trainSamples,
      xProperty: 'stumpf_index',
      yProperties: ['depth_m']
    })
    .setChartType('ScatterChart')
    .setOptions(getChartOptions(true));

    modalChart.style().set({
      height: '450px',
      width: '650px'
    });

    var closeButton = ui.Button({
      label: 'Close Window',
      style: {margin: '10px 0px 0px 0px', alignment: 'right'},
      onClick: function() { mapPanel.remove(modalPanel); }
    });

    var modalPanel = ui.Panel({
      widgets: [
        ui.Label('Regression Model Detailed View', {fontSize: '18px', fontWeight: 'bold'}),
        modalChart,
        closeButton
      ],
      style: {
        position: 'center',
        padding: '20px',
        backgroundColor: 'white',
        border: '2px solid #ccc'
      }
    });

    mapPanel.add(modalPanel);
  });

  chartContainer.add(scatterChart);

  // 10. SETUP INTERACTIVE TRANSECT PROFILER
  profilerContainer.add(ui.Label('Draw Line on Map for Cross-Section Profile 📏', {
    fontWeight: 'bold',
    fontSize: '12px',
    margin: '10px 0px 5px 0px'
  }));

  drawingTools.onDraw(function(geometry) {
    profilerContainer.widgets().reset([
      ui.Label('Draw Line on Map for Cross-Section Profile 📏', {fontWeight: 'bold', fontSize: '12px', margin: '10px 0px 5px 0px'})
    ]);

    var profileSamples = finalDepth.sample({
      region: geometry,
      scale: 10,
      projection: 'EPSG:4326',
      geometries: true
    });

    var profileChart = ui.Chart.feature.byFeature({
      features: profileSamples,
      xProperty: 'system:index',
      yProperties: ['Depth_m']
    })
    .setChartType('LineChart')
    .setOptions({
      title: 'Transect Depth Cross-Section',
      hAxis: {title: 'Sample Along Line'},
      vAxis: {title: 'Depth (m)', direction: -1},
      colors: ['#00008b'],
      lineWidth: 2,
      pointSize: 2
    });

    profileChart.style().set({height: '200px', width: '300px'});
    profilerContainer.add(profileChart);
  });

  // 11. Export GeoTIFF Button
  var exportBtn = ui.Button({
    label: 'Export GeoTIFF to Google Drive',
    style: {width: '280px'},
    onClick: function() {
      Export.image.toDrive({
        image: finalDepth,
        description: 'SDB_Bathymetry_Export',
        scale: 10,
        region: defaultAOI,
        fileFormat: 'GeoTIFF'
      });
      print('Export task initialized! Open the "Tasks" tab in the Code Editor to run it.');
    }
  });
  exportContainer.add(exportBtn);
}

// Add Run Button to Sidebar
var runBtn = ui.Button({
  label: 'Generate Bathymetry Map',
  style: {width: '280px', fontWeight: 'bold'},
  onClick: runBathymetry
});
sidebar.add(runBtn);

// Execute on launch
runBathymetry();
