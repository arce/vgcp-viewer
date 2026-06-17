(function() {
  'use strict';
  
  var engine = null;
  var client = null;
  var isInitialized = false;
  var initRetries = 0;
  var MAX_RETRIES = 50;
  
  function init() {
    if (isInitialized) return;
    
    if (typeof CONFIG === 'undefined' || !CONFIG.apiUrl) {
      console.error('VGP: CONFIG global object is missing or invalid.');
      return;
    }
    
    var container = document.getElementById('svg-container');
    if (!container) {
      if (initRetries < MAX_RETRIES) {
        initRetries++;
        console.warn('VGP: SVG container not found. Retry ' + initRetries + '/' + MAX_RETRIES + '...');
        setTimeout(init, 100);
      } else {
        console.error('VGP: Initialization failed. Max retries reached, container "#svg-container" not found.');
      }
      return;
    }
    
    try {
      engine = new VGPEngine('svg-container');
      client = new VGPClient(CONFIG.apiUrl, engine);
      client.start();
      isInitialized = true;
      console.log('VGP: Initialized successfully');
    } catch (error) {
      console.error('VGP: Initialization error:', error);
    }
  }
  
  function cleanup() {
    window.removeEventListener('beforeunload', cleanup);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    
    if (client && typeof client.stop === 'function') {
      client.stop();
    }
    if (engine && typeof engine.clear === 'function') {
      engine.clear();
    }
    
    client = null;
    engine = null;
    isInitialized = false;
    console.log('VGP: Resources cleaned up successfully');
  }
  
  function handleVisibilityChange() {
    if (!document.hidden && client) {
      if (typeof client.resetPolling === 'function') {
        client.resetPolling(CONFIG.initialInterval);
      } else {
        client.currentInterval = CONFIG.initialInterval;
        if (typeof client.start === 'function') {
          client.stop();
          client.start();
        }
      }
      console.log('VGP: Page visible, polling interval reset');
    }
  }
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  
  window.addEventListener('beforeunload', cleanup);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  
  window.addEventListener('load', function() {
    if (engine && engine.svg) {
      var rect = engine.svg.getBoundingClientRect();
      var originalDisplay = engine.svg.style.display;
      engine.svg.style.display = 'none';
      engine.svg.offsetHeight; 
      engine.svg.style.display = originalDisplay;
      
      console.log('VGP: SVG rendered and reflow forced. Width: ' + rect.width + 'px');
    }
  });
  
  window.addEventListener('error', function(event) {
    console.error('VGP: Uncaught runtime error:', event.error || event.message);
  });
})();