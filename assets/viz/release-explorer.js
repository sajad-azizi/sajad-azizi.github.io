/* Release/campaign presentation. Numerical angular evaluation is delegated to
 * the independently checked NOPhysics real-harmonic evaluator. */
(function () {
  'use strict';
  const config = window.RELEASE_EXPLORER_CONFIG;
  const data = config && window[config.dataGlobal];
  const host = document.getElementById('release-explorer');
  if (!host) return;
  const esc = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  if (!data || !window.NOPhysics || !window.Plotly) {
    host.innerHTML = '<div class="release-shell release-error">The explorer could not load its data. Please reload this page.</div>';
    return;
  }
  window.RELEASE_DATA = data;
  window.RELEASE_SELFTEST = NOPhysics.selftest(data);
  if (!window.RELEASE_SELFTEST.passed) {
    host.innerHTML = '<div class="release-shell release-error">The numerical checks did not pass. The plots are unavailable until the data and evaluator agree.</div>';
    console.error(window.RELEASE_SELFTEST);
    return;
  }
  const isWater = config.molecule === 'h2o';
  const name = isWater ? 'H₂O' : 'N₂';
  const views = ['curves','polar','map','surface','lab','frames'];
  const labels = ['Energy curves','Polar cuts','Energy–angle map','3D distribution','Lab delays','Frames & angles'];
  const leads = [
    'Follow the calculated cross section and angular anisotropy, or compare directional delays at the available sidebands.',
    'Trace a full circle through the molecular z axis. Slide between calculated energies and compare emission directions.',
    'Read energy vertically and electron direction horizontally. Smooth shading is a display interpolation between the actual calculations.',
    'Rotate the distribution to explore emission in all directions. The molecule stays in its own coordinate frame.',
    'Explore the coherent laboratory average over random molecular orientations and all electron directions.',
    'See the same event in the molecular and laboratory frames. Move the angles to understand the geometry.'
  ];
  const state = {dataset:data.meta.default_dataset, view:'curves', observable:'cross', energy:13, alpha:0, beta:0, phi:isWater?90:0, theta:45, labAngle:'0'};
  const colors = {avg:'#147d8a',x:'#3979b4',y:'#c18334',z:'#95619b', delay:'#147d8a',one:'#a85c3b',cc:'#7963a9'};
  const tabs = views.map((view,i) => '<button type="button" role="tab" id="tab-'+view+'" aria-controls="view-'+view+'" aria-selected="'+(!i)+'" data-view="'+view+'"><span class="nav-number">0'+(i+1)+'</span>'+labels[i]+'</button>').join('');
  const mark = isWater
    ? '<path d="M35 72L70 35L105 72" fill="none" stroke="#b3c9cf" stroke-width="10" stroke-linecap="round"/><circle cx="70" cy="35" r="23" fill="#147d8a"/><circle cx="35" cy="72" r="14" fill="#c9dce1"/><circle cx="105" cy="72" r="14" fill="#c9dce1"/>'
    : '<path d="M40 43H100M40 50H100M40 57H100" stroke="#abc9d1" stroke-width="3"/><circle cx="40" cy="50" r="25" fill="#147d8a"/><circle cx="100" cy="50" r="25" fill="#4c9ba5"/>';
  host.innerHTML = '<div class="release-shell">'+
    '<a class="skip-link" href="#release-main">Skip to the explorer</a><div class="release-topline"><a href="../../emol.html#'+config.molecule+'" target="_top">← eMOL · molecular photoionization</a><span class="release-version">Release 0.1.1 · checked data</span></div>'+
    '<header class="release-header"><div><p class="eyebrow">MOLECULAR PHOTOIONIZATION</p><h1>'+name+' <span>explorer</span></h1><p class="page-summary">From energy spectra to emission geometry. Explore the release calculations, with earlier campaign results kept alongside them for context.</p></div><svg class="release-mark" viewBox="0 0 140 100" aria-hidden="true">'+mark+'</svg></header>'+
    '<div class="release-dataset"><div><label for="datasetSelect">Calculation dataset</label><select id="datasetSelect">'+Object.entries(data.channels).map(([key,v])=>'<option value="'+esc(key)+'">'+esc(v.label)+'</option>').join('')+'</select></div><div id="datasetCoverage" class="release-coverage" aria-live="polite"></div></div>'+
    '<nav class="section-nav release-tabs" role="tablist" aria-label="Explore '+name+'">'+tabs+'</nav>'+
    '<main id="release-main" class="release-main"><div class="release-workspace"><div class="release-view-head"><div><h2 id="viewTitle"></h2><p id="viewLead"></p></div><div class="release-control" id="observableControl"><label for="observableSelect">Observable</label><select id="observableSelect"><option value="cross">Cross section</option><option value="two">Two-photon delay</option><option value="one">One-photon delay · harmonic pair</option></select></div></div>'+
    '<div class="release-toolbar" id="releaseToolbar"><div class="release-energy" id="energyControl"><div class="release-energy-top"><span>Electron kinetic energy</span><output id="energyOutput" for="energySlider"></output></div><div class="release-energy-track"><button id="energyPrevious" class="release-step" type="button" aria-label="Previous calculated energy">‹</button><input id="energySlider" type="range" min="0" max="0" value="0" step="1" aria-label="Calculated electron kinetic energy"><button id="energyNext" class="release-step" type="button" aria-label="Next calculated energy">›</button></div><div class="release-energy-caption"><span id="energyMinimum"></span><span id="energyCount"></span><span id="energyMaximum"></span></div></div>'+
    '<details class="release-angles" id="angleControl"><summary>Geometry <span id="angleSummary"></span></summary><div class="release-angle-grid">'+[['alpha','α','0','360'],['beta','β','0','180'],['phi','φ','0','360'],['theta','ϑ','0','180']].map(([key,label,min,max])=>'<label for="'+key+'Angle">'+label+' (degrees)<input id="'+key+'Angle" type="number" min="'+min+'" max="'+max+'" step="5" value="'+state[key]+'"></label>').join('')+'</div><p>α, β set polarization. φ sets the cut plane; ϑ selects the direction used in energy curves. Directional two-photon views use parallel XUV and IR fields.</p></details></div>'+
    '<section class="release-view" id="view-curves" role="tabpanel" aria-labelledby="tab-curves"><div class="release-options"><label id="referenceControl" hidden><input id="referenceToggle" type="checkbox"> Independent reference</label></div><div class="release-plot-grid"><div class="release-plot-card"><h3 id="curveTitleA"></h3><div id="curvePlotA" class="release-plot"></div></div><div class="release-plot-card"><h3 id="curveTitleB"></h3><div id="curvePlotB" class="release-plot"></div></div></div></section>'+
    '<section class="release-view" id="view-polar" role="tabpanel" aria-labelledby="tab-polar" hidden><div class="release-plot-grid"><div class="release-plot-card"><h3 id="polarTitleA"></h3><div id="polarPlotA" class="release-plot"></div></div><div class="release-plot-card"><h3 id="polarTitleB"></h3><div id="polarPlotB" class="release-plot"></div></div></div></section>'+
    '<section class="release-view" id="view-map" role="tabpanel" aria-labelledby="tab-map" hidden><div class="release-options"><label><input id="smoothMap" type="checkbox" checked> Smooth display</label><label><input id="mapSamples" type="checkbox" checked> Mark calculated energies</label></div><div id="mapPlot" class="release-plot release-plot-wide"></div></section>'+
    '<section class="release-view" id="view-surface" role="tabpanel" aria-labelledby="tab-surface" hidden><div id="surfacePlot" class="release-plot release-plot-wide"></div></section>'+
    '<section class="release-view" id="view-lab" role="tabpanel" aria-labelledby="tab-lab" hidden><div id="labContent"><div class="release-options"><label for="labAngle">XUV–IR angle <select id="labAngle"><option value="0">Parallel · 0°</option><option value="90">Perpendicular · 90°</option></select></label><span class="release-note-badge">Expansion origin</span></div><div class="release-plot-grid"><div class="release-plot-card"><h3>Delay components</h3><div id="labPlotA" class="release-plot"></div></div><div class="release-plot-card"><h3>Interference visibility</h3><div id="labPlotB" class="release-plot"></div></div></div></div><div id="labEmpty" class="release-empty" hidden><strong>No sidebands in this historical dataset</strong>Choose a release dataset to explore the two-photon and laboratory delays.</div></section>'+
    '<section class="release-view" id="view-frames" role="tabpanel" aria-labelledby="tab-frames" hidden><div id="frameGuide"></div></section>'+
    '<div class="release-empty" id="angularEmpty" role="status" hidden><strong>This emission geometry has no resolved signal</strong>The selected direction or cut lies on an amplitude node for this polarization. Change φ, ϑ or the polarization angles to explore a nonzero emission direction; the delay is undefined at a node.</div><p class="release-caption" id="viewCaption"></p></div></main>'+
    '<details class="release-provenance"><summary>About these calculations and numerical checks</summary><p id="datasetNotes"></p><p>'+esc((data.meta.notes||[]).join(' '))+'</p><p>One-photon delay uses the exact E − ℏω and E + ℏω dipole pair: τ₁ = arg[F(E + ℏω) F(E − ℏω)*] / (2ω). It is a finite difference, not an infinitesimal energy derivative. Two-photon delay is τR = arg[Fem Fabs*] / (2ω). Both use the expansion origin; the default hole-centroid output is a different convention for water.</p><p>The full nine Cartesian photon pairs are retained. The final-state factor (−i)<sup>l</sup> exp(iσ<sub>l</sub>) is applied to both two-photon paths. Amplitude nodes are left undefined. Lines guide the eye; no new calculations are implied between energy samples.</p><p id="checkSummary"></p></details></div>';
  const $ = id => document.getElementById(id);
  const dataset = () => data.channels[state.dataset];
  const points = () => state.observable === 'cross' ? dataset().onePhoton : dataset().sidebands;
  const fmt = value => Number(value.toFixed(4)).toString();
  const rad = value => value * Math.PI / 180;
  const eps = () => NOPhysics.polarization(rad(state.alpha), rad(state.beta));
  const selected = () => points().reduce((best,p)=>Math.abs(p.energy_ev-state.energy)<Math.abs(best.energy_ev-state.energy)?p:best, points()[0]);
  const halfPeriod = () => dataset().sidebands.length ? Math.PI*24.188843265857/(2*dataset().sidebands[0].omega_hartree) : undefined;
  const metric = () => state.observable === 'cross' ? 'dσ/dΩ (Mb sr⁻¹)' : (state.observable === 'two' ? 'τR (as)' : 'τ₁ (as)');
  const measure = point => state.observable === 'cross' ? NOPhysics.prepareOnePhoton(point,eps()) : state.observable === 'two' ? NOPhysics.prepareTwoPhoton(point,eps()) : NOPhysics.prepareOnePhotonDelay(point,dataset(),eps());
  const scalar = value => state.observable === 'cross' ? value : value.delay_as;
  const maxGap = () => dataset().max_energy_gap || 1.01;
  const baseLayout = () => ({paper_bgcolor:'rgba(0,0,0,0)',plot_bgcolor:'#fff',font:{family:'-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',color:'#405a6b',size:11},margin:{l:65,r:24,t:22,b:58},hovermode:'closest',legend:{orientation:'h',x:0,y:1.15,font:{size:10}},xaxis:{gridcolor:'#edf1f4',zeroline:false,title:{text:'Electron kinetic energy (eV)',standoff:12}},yaxis:{gridcolor:'#edf1f4',zerolinecolor:'#cbd8e0',title:{standoff:10}},uirevision:state.dataset+'-'+state.observable});
  const plotConfig = {responsive:true,displaylogo:false,scrollZoom:false,modeBarButtonsToRemove:['select2d','lasso2d'],toImageButtonOptions:{format:'svg',filename:config.molecule+'-emol'}};
  const legendRoom = (rows=2) => ({margin:{l:65,r:24,t:window.innerWidth<600?26+rows*24:38,b:58},legend:{orientation:'h',x:0,y:1.04,yanchor:'bottom',font:{size:10}}});
  const plot = (id,traces,layout) => Plotly.react($(id),traces,Object.assign(baseLayout(),layout),plotConfig).then(notifyResize);
  const line = (x,y,label,color,extra={}) => Object.assign({type:'scatter',mode:'lines+markers',name:label,x,y,line:{color,width:2},marker:{color,size:6},connectgaps:false,hovertemplate:'%{x:.4g} eV<br>%{y:.5g}<extra>'+label+'</extra>'},extra);
  function gapArrays(pool,values,phaseAware=false) {
    const x=[], y=[];
    pool.forEach((p,i)=>{if(i && (p.energy_ev-pool[i-1].energy_ev>maxGap() || (phaseAware&&values[i]!==null&&values[i-1]!==null&&Math.abs(values[i]-values[i-1])>halfPeriod()))){x.push((p.energy_ev+pool[i-1].energy_ev)/2);y.push(null);} x.push(p.energy_ev);y.push(values[i]);});
    return {x,y};
  }
  function series(pool,values,label,color,extra,phaseAware=false) {const g=gapArrays(pool,values,phaseAware);return line(g.x,g.y,label,color,extra);}
  function breakPhase(values) {
    if(state.observable==='cross')return values;
    const half=halfPeriod();
    return values.map((value,i)=>value!==null&&i&&values[i-1]!==null&&Math.abs(value-values[i-1])>half?null:value);
  }
  function circleSample(point,step=3) {
    const fn=measure(point), angles=[],values=[],strength=[];
    for(let angle=0;angle<=360;angle+=step){const t=angle<=180?angle:360-angle;const p=state.phi+(angle<=180?0:180);const result=fn(rad(t),rad(p));angles.push(angle);values.push(scalar(result));strength.push(state.observable==='cross'?result:result.strength);}
    return {angles,values:breakPhase(values),strength};
  }
  function geometryText(){return 'α '+state.alpha+'° · β '+state.beta+'° · φ '+state.phi+'°';}
  function showEmptyCut(values){
    const finite=values.filter(v=>v!==null);
    const floor=1e-12*Math.max(...dataset().onePhoton.map(p=>p.sigma_mb.avg))/(4*Math.PI);
    const empty=!finite.length||(state.observable==='cross'&&Math.max(...finite.map(Math.abs))<floor);
    $('angularEmpty').hidden=!empty;
    return empty;
  }
  function updateControls(){
    const d=dataset(), pool=points();
    $('datasetSelect').value=state.dataset;
    const ir=d.sidebands.length?d.sidebands[0].omega_hartree*27.211386245988:null;
    const low=d.onePhoton[0].energy_ev, high=d.onePhoton[d.onePhoton.length-1].energy_ev;
    const missing=d.missing_energies_ev||d.missing_energies||[];
    $('datasetCoverage').innerHTML='<strong>'+d.onePhoton.length+' calculated energies</strong> · '+fmt(low)+'–'+fmt(high)+' eV'+(d.sidebands.length?' · '+d.sidebands.length+' sideband'+(d.sidebands.length>1?'s':''):'')+'<small>'+(ir?'IR '+fmt(ir)+' eV'+(Math.abs(ir-1.5498)<.001?' · 800 nm':'')+' · expansion origin': 'One-photon campaign'+(missing.length?' · gaps at '+missing.map(fmt).join(', ')+' eV':''))+'</small>';
    $('observableSelect').value=state.observable;
    Array.from($('observableSelect').options).forEach(o=>{o.disabled=o.value!=='cross'&&!d.sidebands.length;});
    $('observableControl').hidden=['lab','frames'].includes(state.view);
    $('releaseToolbar').hidden=['lab','frames'].includes(state.view);
    $('energyControl').hidden=['curves','map'].includes(state.view);
    $('angleControl').hidden=state.view==='curves'&&state.observable==='cross';
    $('angleSummary').textContent=geometryText();
    if(pool.length){
      const current=selected();state.energy=current.energy_ev;const index=pool.indexOf(current);
      $('energySlider').max=pool.length-1;$('energySlider').value=index;$('energySlider').disabled=pool.length===1;
      $('energySlider').setAttribute('aria-valuetext',fmt(current.energy_ev)+' electronvolts');
      $('energyOutput').textContent=fmt(current.energy_ev)+' eV';
      $('energyPrevious').disabled=index===0;$('energyNext').disabled=index===pool.length-1;
      $('energyMinimum').textContent=fmt(pool[0].energy_ev)+' eV';$('energyMaximum').textContent=fmt(pool[pool.length-1].energy_ev)+' eV';
      $('energyCount').textContent=pool.length===1?'One calculated energy':(index+1)+' of '+pool.length+' calculated points';
    }
    $('datasetNotes').textContent=(d.notes||[]).join(' ');
    const provenance=(data.meta.dataset_provenance||{})[state.dataset]||data.meta;
    const identity=['Snapshot '+provenance.snapshot,provenance.release?'eMOL '+provenance.release:null,provenance.commit?'source '+provenance.commit.slice(0,8):null].filter(Boolean).join(' · ');
    $('checkSummary').textContent=identity+'. '+window.RELEASE_SELFTEST.checks+' browser numerical checks passed across the available datasets against independent exported reference vectors. The data export also checks the HDF5 cross sections and coherent delay products.';
    $('referenceControl').hidden=!(state.view==='curves'&&state.observable==='cross'&&d.reference);
  }
  function renderCurves(){
    const d=dataset(), pool=points();
    if(state.observable==='cross'){
      $('curveTitleA').textContent='Photoionization cross section';$('curveTitleB').textContent='Angular anisotropy';
      const traces=['avg','x','y','z'].map(q=>series(pool,pool.map(p=>p.sigma_mb[q]),q==='avg'?'Average':'ε ∥ '+q,colors[q],q==='avg'?{}:{visible:'legendonly'}));
      const beta=[series(pool,pool.map(p=>p.beta),'β',colors.avg)];
      if($('referenceToggle').checked&&d.reference){
        const r=d.reference;traces.push(line(r.energy_ev,r.sigma_mb,r.label,'#9b7955',{line:{color:'#9b7955',width:1.5,dash:'dot'},marker:{symbol:'triangle-up',size:5}}));
        beta.push(line(r.energy_ev,r.beta,r.label,'#9b7955',{line:{color:'#9b7955',width:1.5,dash:'dot'},marker:{symbol:'triangle-up',size:5}}));
      }
      plot('curvePlotA',traces,Object.assign(legendRoom($('referenceToggle').checked?4:2),{yaxis:{title:{text:'Cross section σ (Mb)'},gridcolor:'#edf1f4',rangemode:'tozero'}}));
      plot('curvePlotB',beta,Object.assign(legendRoom($('referenceToggle').checked?2:1),{yaxis:{title:{text:'Anisotropy β'},gridcolor:'#edf1f4'}}));
      $('viewCaption').textContent='The orientation average is (σx + σy + σz)/3. Select a legend label to show a Cartesian polarization. Lines connect neighboring calculated energies only; missing energies and uncomputed intervals remain gaps.'+(isWater?' β is a finite-basis result and retains angular-convergence sensitivity.':'');
    }else{
      const result=pool.map(p=>measure(p)(rad(state.theta),rad(state.phi)));
      showEmptyCut(result.map(v=>v.delay_as));
      $('curveTitleA').textContent=state.observable==='two'?'Directional two-photon delay':'Directional one-photon delay';$('curveTitleB').textContent='Two-path signal strength';
      plot('curvePlotA',[series(pool,result.map(v=>v.delay_as),metric(),colors.delay,{},true)],{yaxis:{title:{text:metric()},gridcolor:'#edf1f4'}});
      plot('curvePlotB',[series(pool,result.map(v=>v.strength),'Mean path intensity',colors.one)],{yaxis:{title:{text:'Intensity (a.u.)'},gridcolor:'#edf1f4',rangemode:'tozero'}});
      $('viewCaption').textContent='Electron direction ϑ '+state.theta+'°, φ '+state.phi+'°; '+geometryText()+'. '+delayCaption();
    }
  }
  function delayCaption(){return (state.observable==='two'?'Parallel, linearly polarized XUV and IR; full nine-component amplitudes. ':'Exact dipole pairs at E ± ℏω; finite-difference phase delay. ')+'Expansion origin throughout. Undefined amplitude nodes and phase-wrap jumps are left blank. Connecting lines guide the eye.';}
  function renderPolar(){
    const point=selected(), sample=circleSample(point), values=sample.values, valid=values.filter(v=>v!==null);
    if(showEmptyCut(values)&&state.observable==='cross')values.fill(0);
    $('polarTitleA').textContent=state.observable==='cross'?'Emission pattern':'Signed angular delay';
    $('polarTitleB').textContent=state.observable==='cross'?'Cross section along the cut':'Delay along the cut';
    let radial=values, polarTraces=[];
    let radialAxis={title:{text:metric()},tickfont:{size:10},gridcolor:'#e4ebef',linecolor:'#dce5eb',angle:90};
    if(state.observable!=='cross'){
      const limit=Math.max(1,...valid.map(Math.abs))*1.15;
      radial=values.map(v=>v===null?null:v+limit);
      polarTraces.push({type:'scatterpolar',theta:sample.angles,r:sample.angles.map(()=>limit),mode:'lines',line:{color:'#a9bac5',width:1,dash:'dot'},name:'Zero delay',hoverinfo:'skip'});
      radialAxis=Object.assign(radialAxis,{range:[0,2*limit],tickvals:[0,limit/2,limit,1.5*limit,2*limit],ticktext:[-limit,-limit/2,0,limit/2,limit].map(v=>Math.round(v)+' as')});
    }
    polarTraces.push({type:'scatterpolar',theta:sample.angles,r:radial,customdata:values,mode:'lines',connectgaps:false,line:{color:colors.avg,width:2.5},name:metric(),hovertemplate:'Angle %{theta:.0f}°<br>%{customdata:.5g}<extra>'+metric()+'</extra>'});
    plot('polarPlotA',polarTraces,{margin:{l:65,r:65,t:38,b:45},showlegend:false,polar:{radialaxis:radialAxis,angularaxis:{rotation:90,direction:'clockwise',dtick:45,gridcolor:'#e4ebef'}}});
    plot('polarPlotB',[{type:'scatter',mode:'lines',x:sample.angles,y:values,line:{color:colors.avg,width:2.5},connectgaps:false,hovertemplate:'%{x:.0f}°<br>%{y:.5g}<extra>'+metric()+'</extra>'}],{showlegend:false,xaxis:{title:{text:'Angle around the cut (degrees)'},range:[0,360],dtick:90,gridcolor:'#edf1f4'},yaxis:{title:{text:metric()},gridcolor:'#edf1f4',zerolinecolor:'#adbfc9'}});
    $('viewCaption').textContent=fmt(point.energy_ev)+' eV · φ '+state.phi+'° cut plane. The top of the polar plot is +z; 180° points along −z. '+(state.observable==='cross'?'The radius is the differential cross section in Mb sr⁻¹.': 'The dotted circle is zero delay; inward values are negative and outward values positive. '+delayCaption());
  }
  function renderMap(){
    const pool=points(), samples=pool.map(p=>circleSample(p,3)), angles=samples[0].angles;
    const sampled={angles,energies:pool.map(p=>p.energy_ev),values:samples.map(s=>s.values),maxEnergyGap:maxGap()};
    if(showEmptyCut(sampled.values.flat())&&state.observable==='cross')sampled.values.forEach(row=>row.fill(null));
    if(state.observable!=='cross')sampled.halfPeriod=halfPeriod();
    const smoothing=$('smoothMap').checked;
    // Interpolate each supported energy interval separately. A uniform grid
    // spanning all energies can silently miss isolated sidebands altogether.
    const groups=[];
    pool.forEach((point,index)=>{if(!index||point.energy_ev-pool[index-1].energy_ev>maxGap())groups.push([]);groups[groups.length-1].push(index);});
    const finite=sampled.values.flat().filter(v=>v!==null), limit=Math.max(1e-12,...finite.map(Math.abs));
    const traces=groups.map((indices,groupIndex)=>{
      const local={angles,energies:indices.map(i=>sampled.energies[i]),values:indices.map(i=>sampled.values[i]),maxEnergyGap:maxGap()};
      if(sampled.halfPeriod)local.halfPeriod=sampled.halfPeriod;
      const grid=smoothing?NOMap.interpolate(local,{angleCount:271,energyCount:Math.max(2,Math.round(200*indices.length/pool.length))}):{x:angles,y:local.energies,z:local.values};
      if(indices.length===1)grid.y=[local.energies[0]-.12,local.energies[0]+.12];
      return {type:'heatmap',x:grid.x,y:grid.y,z:grid.z,zsmooth:false,connectgaps:false,hoverongaps:false,colorscale:state.observable==='cross'?'Viridis':'RdBu',reversescale:state.observable!=='cross',zmin:state.observable==='cross'?0:-limit,zmax:limit,showscale:groupIndex===0,colorbar:{title:{text:metric(),side:'right'},thickness:14,len:.9},hovertemplate:'Angle %{x:.0f}°<br>%{y:.4g} eV<br>%{z:.5g}<extra>'+metric()+'</extra>'};
    });
    if($('mapSamples').checked)traces.push({type:'scatter',mode:'markers',x:pool.map(()=>0),y:sampled.energies,marker:{color:'#fff',line:{color:'#203d50',width:1},size:7,symbol:'diamond'},name:'Calculated energies',hovertemplate:'Calculated: %{y:.4g} eV<extra></extra>',showlegend:false});
    plot('mapPlot',traces,{margin:{l:70,r:90,t:20,b:60},xaxis:{title:{text:'Angle around the φ = '+state.phi+'° cut (degrees)'},range:[0,360],dtick:60},yaxis:{title:{text:'Electron kinetic energy (eV)'},range:pool.length===1?[pool[0].energy_ev-.15,pool[0].energy_ev+.15]:undefined,tickmode:pool.length===1?'array':'auto',tickvals:pool.length===1?[pool[0].energy_ev]:undefined,ticktext:pool.length===1?[fmt(pool[0].energy_ev)]:undefined},showlegend:false});
    $('viewCaption').textContent=(pool.length===1?'Only one sideband is available, so this is a single calculated energy row. No energy interpolation is performed. ':smoothing?'Smooth shading interpolates only between neighboring calculated samples. Large energy gaps, undefined nodes and phase jumps remain blank. ':'Each row is a calculated energy. ')+'Diamonds mark the calculated energies. '+(state.observable==='cross'?'Color gives dσ/dΩ in Mb sr⁻¹.':delayCaption());
  }
  function renderSurface(){
    const point=selected(), fn=measure(point), nTheta=37,nPhi=73,rows=[],strengths=[];
    for(let i=0;i<nTheta;i++){
      const row=[], sr=[];
      for(let j=0;j<nPhi;j++){const v=fn(Math.PI*i/(nTheta-1),2*Math.PI*j/(nPhi-1));row.push(scalar(v));sr.push(state.observable==='cross'?v:v.strength);}
      rows.push(row);strengths.push(sr);
    }
    if(state.observable!=='cross'){
      // Plotly interpolates within surface cells. Remove vertices on both
      // sides of a principal-phase discontinuity instead of coloring through
      // an artificial intermediate delay; include the periodic azimuth seam.
      const mask=rows.map(row=>row.map(v=>v===null)), half=halfPeriod();
      const check=(i,j,k,l)=>{if(rows[i][j]!==null&&rows[k][l]!==null&&Math.abs(rows[i][j]-rows[k][l])>half){mask[i][j]=true;mask[k][l]=true;}};
      for(let i=0;i<nTheta;i++)for(let j=0;j<nPhi;j++){
        if(i+1<nTheta)check(i,j,i+1,j);
        if(j+1<nPhi)check(i,j,i,j+1);
      }
      for(let i=0;i<nTheta-1;i++)for(let j=0;j<nPhi-1;j++){
        const corners=[rows[i][j],rows[i+1][j],rows[i][j+1],rows[i+1][j+1]].filter(v=>v!==null);
        if(corners.length>1&&Math.max(...corners)-Math.min(...corners)>half){mask[i][j]=mask[i+1][j]=mask[i][j+1]=mask[i+1][j+1]=true;}
      }
      for(let i=0;i<nTheta;i++){const seam=mask[i][0]||mask[i][nPhi-1];mask[i][0]=seam;mask[i][nPhi-1]=seam;}
      for(let i=0;i<nTheta;i++)for(let j=0;j<nPhi;j++)if(mask[i][j])rows[i][j]=null;
    }
    const scale=Math.max(...strengths.flat())||1, x=[],y=[],z=[];
    for(let i=0;i<nTheta;i++){
      const xr=[],yr=[],zr=[],theta=Math.PI*i/(nTheta-1);
      for(let j=0;j<nPhi;j++){
        const phi=2*Math.PI*j/(nPhi-1), radius=strengths[i][j]/scale;
        if(rows[i][j]===null){xr.push(null);yr.push(null);zr.push(null);}else{xr.push(radius*Math.sin(theta)*Math.cos(phi));yr.push(radius*Math.sin(theta)*Math.sin(phi));zr.push(radius*Math.cos(theta));}
      }x.push(xr);y.push(yr);z.push(zr);
    }
    const surface={type:'surface',x,y,z,surfacecolor:rows,colorscale:state.observable==='cross'?'Viridis':'RdBu',reversescale:state.observable!=='cross',showscale:true,connectgaps:false,colorbar:{title:{text:metric(),side:'right'},thickness:14,len:.8},hovertemplate:'%{surfacecolor:.5g}<extra>'+metric()+'</extra>',lighting:{ambient:.8,diffuse:.6,roughness:.7},contours:{x:{show:false},y:{show:false},z:{show:false}}};
    if(state.observable!=='cross'){const limit=Math.max(1,...rows.flat().filter(v=>v!==null).map(Math.abs));surface.cmin=-limit;surface.cmax=limit;}
    const traces=[surface];
    ['x','y','z'].forEach((axis,k)=>{const coord=[0,0,0];coord[k]=1.25;traces.push({type:'scatter3d',mode:'lines+text',x:[0,coord[0]],y:[0,coord[1]],z:[0,coord[2]],text:['',axis],textposition:'top center',line:{color:'#8ca5b5',width:3},hoverinfo:'skip',showlegend:false});});
    const previous=$('surfacePlot').layout;
    const camera=previous&&previous.scene&&previous.scene.camera?previous.scene.camera:{eye:{x:1.6,y:1.6,z:.8}};
    plot('surfacePlot',traces,{margin:{l:0,r:65,t:5,b:5},scene:{aspectmode:'cube',xaxis:{visible:false,range:[-1.4,1.4]},yaxis:{visible:false,range:[-1.4,1.4]},zaxis:{visible:false,range:[-1.4,1.4]},camera,dragmode:'orbit'},showlegend:false});
    $('viewCaption').textContent=fmt(point.energy_ev)+' eV. Drag to rotate; use the chart controls to zoom. '+(state.observable==='cross'?'Radius is proportional to dσ/dΩ, normalized to its maximum; color retains the physical cross section.':'Radius shows relative path intensity, while color shows signed delay. Undefined nodes are omitted. '+delayCaption());
  }
  function renderLab(){
    const pool=dataset().sidebands, available=pool.length>0;
    $('labContent').hidden=!available;$('labEmpty').hidden=available;
    if(!available){$('viewCaption').textContent='Historical campaigns are presented only with their available one-photon data.';return;}
    const traces=[['tau_R_as','Two-photon τR',colors.delay],['tau_1_as','One-photon τ₁',colors.one],['tau_cc_as','Difference τR − τ₁',colors.cc]].map(([key,label,color])=>series(pool,pool.map(p=>p.lab[state.labAngle][key]),label,color));
    plot('labPlotA',traces,Object.assign(legendRoom(3),{yaxis:{title:{text:'Delay (as)'},gridcolor:'#edf1f4',zerolinecolor:'#b8c9d3'}}));
    plot('labPlotB',[series(pool,pool.map(p=>p.lab[state.labAngle].fringe_depth),'Fringe depth',colors.avg)],{yaxis:{title:{text:'Fringe depth'},range:[0,1.03],gridcolor:'#edf1f4'}});
    $('viewCaption').textContent='Random molecular orientations and 4π electron collection; XUV–IR angle '+state.labAngle+'°. The interference amplitudes are averaged coherently before taking their phase. Expansion origin. '+(isWater?'The 1b₁ and 3a₁ release datasets use different IR photon energies; their values are not a matched channel-delay comparison.':'These lab averages are computed outputs; release 0.1.1 did not validate them as physical laboratory benchmarks.');
  }
  let frameGuide=null, pending=0;
  function render(){
    updateControls();
    $('angularEmpty').hidden=true;
    const index=views.indexOf(state.view);$('viewTitle').textContent=labels[index];$('viewLead').textContent=leads[index];
    views.forEach(view=>{$('view-'+view).hidden=view!==state.view;const tab=$('tab-'+view);tab.setAttribute('aria-selected',view===state.view?'true':'false');tab.tabIndex=view===state.view?0:-1;});
    if(state.view==='frames'){
      if(!frameGuide)frameGuide=EmolSections.buildFrameGuide($('frameGuide'),{meta:{molecule:config.frameMolecule}});
      $('viewCaption').textContent=isWater?'Water lies in the xz plane. The molecular +z axis points from oxygen toward the hydrogen bisector.':'The molecular z axis follows the N–N bond. For a linear molecule, rotation about the bond does not change the nuclear geometry.';
    }else({curves:renderCurves,polar:renderPolar,map:renderMap,surface:renderSurface,lab:renderLab}[state.view])();
    notifyResize();
  }
  function schedule(){cancelAnimationFrame(pending);pending=requestAnimationFrame(render);}
  function activate(view){if(!views.includes(view))return;state.view=view;render();}
  function setDataset(key){if(!data.channels[key])return;state.dataset=key;if(!dataset().sidebands.length)state.observable='cross';render();}
  $('datasetSelect').addEventListener('change',event=>setDataset(event.target.value));
  $('observableSelect').addEventListener('change',event=>{state.observable=event.target.value;render();});
  $('energySlider').addEventListener('input',event=>{state.energy=points()[Number(event.target.value)].energy_ev;schedule();});
  $('energyPrevious').addEventListener('click',()=>{const pool=points();state.energy=pool[Math.max(0,pool.indexOf(selected())-1)].energy_ev;render();});
  $('energyNext').addEventListener('click',()=>{const pool=points();state.energy=pool[Math.min(pool.length-1,pool.indexOf(selected())+1)].energy_ev;render();});
  ['alpha','beta','phi','theta'].forEach(key=>$(key+'Angle').addEventListener('input',event=>{if(!event.target.validity.valid||event.target.value==='')return;state[key]=Number(event.target.value);schedule();}));
  ['referenceToggle','smoothMap','mapSamples'].forEach(id=>$(id).addEventListener('change',schedule));
  $('labAngle').addEventListener('change',event=>{state.labAngle=event.target.value;render();});
  views.forEach((view,index)=>{
    $('tab-'+view).addEventListener('click',()=>activate(view));
    $('tab-'+view).addEventListener('keydown',event=>{let next=index;if(event.key==='ArrowRight')next=(index+1)%views.length;else if(event.key==='ArrowLeft')next=(index+views.length-1)%views.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=views.length-1;else return;event.preventDefault();activate(views[next]);$('tab-'+views[next]).focus();});
  });
  let lastHeight=0;
  function notifyResize(){
    if(window.parent===window)return;
    const height=Math.ceil(host.getBoundingClientRect().height);
    if(height===lastHeight)return;lastHeight=height;
    window.parent.postMessage({type:config.resizeType,height},window.location.origin==='null'?'*':window.location.origin);
  }
  if(window.ResizeObserver)new ResizeObserver(notifyResize).observe(host);
  window.addEventListener('resize',()=>{document.querySelectorAll('.release-view:not([hidden]) .js-plotly-plot').forEach(el=>Plotly.Plots.resize(el));if(['curves','lab'].includes(state.view))schedule();notifyResize();});
  window.ReleaseExplorer={activate,setDataset,state,render};
  render();
})();
