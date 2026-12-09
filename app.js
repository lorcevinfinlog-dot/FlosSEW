(() => {
  const canvas = document.getElementById('artboard');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const floxConfig=window.FLOXZERT_CONFIG||{};
  const cloudApiBase=typeof floxConfig.apiBase==='string'?floxConfig.apiBase.trim().replace(/\/+$/,''):'';
  const turnstileSiteKey=typeof floxConfig.turnstileSiteKey==='string'?floxConfig.turnstileSiteKey.trim():'';
  const nativeFetch=window.fetch.bind(window);
  window.fetch=(input,init={})=>{
    if(typeof input==='string'&&cloudApiBase&&/^\/api\/(auth(?:\/|$)|projects(?:\/|$)|preferences(?:\/|$)|sync-state(?:\/|$)|learning(?:\/|$)|multiplayer(?:\/|$))/.test(input)){
      const headers=new Headers(init.headers||{}),token=localStorage.getItem('floxzert-cloud-token');
      if(token)headers.set('Authorization',`Bearer ${token}`);
      return nativeFetch(`${cloudApiBase}${input}`,{...init,headers});
    }
    return nativeFetch(input,init)
  };
  const OAUTH_NAMES={google:'Google',github:'GitHub',apple:'Apple',oidc:'корпоративный SSO'};
  const TEAM_SSO_FEATURE_ID='catalog:0. Первый запуск, аккаунт и гайд:SSO для команд';
  const COMMUNITY_FORUM_FEATURE_ID='catalog:0. Первый запуск, аккаунт и гайд:Форум сообщества';
  let oauthReturnMessage='',oauthReturnPromise=Promise.resolve();
  function consumeOAuthCallback(hash,fromDesktop=false){
    const rawHash=String(hash||'').replace(/^#/,'');
    if(!/oauth_(code|error)=/.test(rawHash))return Promise.resolve();
    const params=new URLSearchParams(rawHash);
    const stateStorage=desktopLocalAI||fromDesktop?localStorage:sessionStorage;
    const expected=stateStorage.getItem('floxzert-oauth-state');
    stateStorage.removeItem('floxzert-oauth-state');
    if(!fromDesktop)history.replaceState(null,'',location.pathname+location.search);
    if(!expected||params.get('state')!==expected){
      oauthReturnMessage='Вход отклонён: не совпал код проверки. Попробуйте ещё раз.';
      return Promise.resolve()
    }
    if(params.get('oauth_error')){
      const errors={provider_denied:'Вход отменён у провайдера.',provider_unavailable:'Этот способ входа ещё не настроен на сервере.',provider_failed:'Провайдер не подтвердил вход. Проверьте его настройки и попробуйте снова.'};
      oauthReturnMessage=errors[params.get('oauth_error')]||'Вход не выполнен. Попробуйте ещё раз.';
      return Promise.resolve()
    }
    const code=params.get('oauth_code'),state=params.get('state');
    if(!code||!cloudApiBase){
      oauthReturnMessage='Вход не выполнен: сервер авторизации недоступен.';
      return Promise.resolve()
    }
    return (async()=>{
      const response=await nativeFetch(`${cloudApiBase}/api/auth/oauth/exchange`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,state})
      });
      const result=await response.json();
      if(response.status===202&&result.totp_required){
        activeTotpChallenge=result.challenge||'';
        $('accountForm').classList.add('hidden');
        $('accountProviderGrid').classList.add('hidden');
        $('totpChallengePanel').classList.remove('hidden');
        $('totpChallengeStatus').textContent='Введите код из приложения-аутентификатора.';
        $('totpChallengeCode').value='';
        $('totpChallengeCode').focus();
        return;
      }
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      if(!result.token||!result.user)throw new Error('Сервер не подтвердил вход');
      localStorage.setItem('floxzert-cloud-token',result.token);
      localStorage.setItem('floxzert-cloud-expires-at',String(result.expires_at||''));
      localStorage.setItem('floxzert-account',JSON.stringify(result.user));
      syncTotpButtons(Boolean(result.user.totp_enabled));
      localStorage.setItem('floxzert-guest','false');
      $('accountEmail').value=result.user.email||'';
      $('accountName').value=result.user.name||'';
      setAccountMode('login');
      $('accountLogout').classList.remove('hidden');
      $('accountStatus').textContent=`Вход выполнен: ${result.user.name||result.user.email} · облачная синхронизация включена`;
      enterAccount();
      updateAiAccess();
      oauthReturnMessage=`Вход через ${OAUTH_NAMES[params.get('provider')]||'внешний сервис'} выполнен`;
    })().catch(error=>{
      console.error('OAuth exchange failed',error);
      oauthReturnMessage=`Вход не выполнен: ${error.message||'не удалось создать сессию'}`;
    })
  }
  async function completeMagicLogin(result){
    if(result.totp_required){
      activeTotpChallenge=result.challenge||'';
      $('accountForm').classList.add('hidden');
      $('accountProviderGrid').classList.add('hidden');
      $('totpChallengePanel').classList.remove('hidden');
      $('totpChallengeStatus').textContent='Введите код из приложения-аутентификатора.';
      $('totpChallengeCode').value='';
      $('totpChallengeCode').focus();
      return;
    }
    if(typeof result.token!=='string'||!result.user?.email)throw new Error('Сервер не подтвердил вход');
    const previous=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    const profile={
      email:result.user.email,name:result.user.name||'',
      language:previous?.language||$('accountLanguage').value,
      timezone:previous?.timezone||$('accountTimezone').value,
      plan:result.user.plan||'free',consent:Boolean(previous?.consent),
      totp_enabled:Boolean(result.user.totp_enabled)
    };
    localStorage.setItem('floxzert-cloud-token',result.token);
    localStorage.setItem('floxzert-cloud-expires-at',String(result.expires_at||''));
    localStorage.setItem('floxzert-account',JSON.stringify(profile));
    localStorage.setItem('floxzert-guest','false');
    syncTotpButtons(profile.totp_enabled);
    $('accountEmail').value=profile.email;
    $('accountName').value=profile.name;
    $('accountPassword').value='';
    setAccountMode('login');
    syncAccountOverview(profile);
    $('accountStatus').textContent=`Вход выполнен: ${profile.name||profile.email} · облачная синхронизация включена`;
    $('accountLogout').classList.remove('hidden');
    enterAccount();
    updateAiAccess();
    await initializeProjectStorage();
    if(!apiReady)throw new Error('Вход выполнен, но облачный проект не загрузился. Проверьте подключение и повторите попытку.');
    loadAiProvider();
    notify('Вход по ссылке выполнен');
  }
  const labels = {select:'Перемещение',brush:'Кисть',pencil:'Карандаш',eraser:'Ластик',fill:'Заливка',line:'Линия',rect:'Прямоугольник',roundrect:'Скруглённый прямоугольник',ellipse:'Эллипс',triangle:'Треугольник',polygon:'Многоугольник',star:'Звезда',model3d:'3D-примитив',text:'Текст',lasso:'Свободное лассо',polygonLasso:'Полигональное рисование',quick:'Быстрое выделение',smartSplit:'Умное разделение',magic:'Волшебная палочка',cloneStamp:'Штамп клонирования',blur:'Размытие',eyedropper:'Пипетка'};
  const AI_MODELS={'flox-mini':['Flox Mini 0.1.0.1'],flox:['Flox 0.1.0.1'],floxzert:['Flox Mini 0.1.0.1'],gemini:['gemini-2.5-flash','gemini-2.5-pro'],openai:['gpt-4o-mini','gpt-4.1-mini','gpt-4o'],anthropic:['claude-haiku-4-5','claude-sonnet-4-5'],deepseek:['deepseek-chat','deepseek-reasoner'],custom:['custom']};
  const AI_PROVIDER_NAMES={'flox-mini':'Flox Mini',flox:'Flox',floxzert:'Flox Mini',gemini:'Gemini',openai:'OpenAI',anthropic:'Anthropic',deepseek:'DeepSeek',custom:'OpenAI-compatible'};
  const desktopLocalAI=window.floxDesktop?.isDesktop===true;
  const localDevelopmentHost=['localhost','127.0.0.1','::1'].includes(location.hostname);
  if(desktopLocalAI&&$('desktopDownloadButton'))$('desktopDownloadButton').classList.add('hidden');
  const shortcutDefaults = [
    {id:'save',title:'Сохранить проект',category:'Файл',keys:['Ctrl+S']},
    {id:'saveAs',title:'Сохранить копию .flosk (desktop)',category:'Файл',keys:['Ctrl+Shift+S']},
    {id:'open',title:'Импортировать файл или изображение',category:'Файл',keys:['Ctrl+O']},
    {id:'newProject',title:'Создать проект',category:'Файл',keys:['Ctrl+N']},
    {id:'undo',title:'Отменить',category:'Правка',keys:['Ctrl+Z']},
    {id:'redo',title:'Повторить',category:'Правка',keys:['Ctrl+Shift+Z','Ctrl+Y']},
    {id:'copy',title:'Копировать выделенное',category:'Правка',keys:['Ctrl+C']},
    {id:'cut',title:'Вырезать выделенное',category:'Правка',keys:['Ctrl+X']},
    {id:'paste',title:'Вставить',category:'Правка',keys:['Ctrl+V']},
    {id:'duplicate',title:'Дублировать со смещением',category:'Правка',keys:['Ctrl+D']},
    {id:'delete',title:'Удалить выделенное',category:'Правка',keys:['Delete','Backspace']},
    {id:'selectAll',title:'Выделить все объекты кадра',category:'Выделение',keys:['Ctrl+A']},
    {id:'deselect',title:'Снять выделение',category:'Выделение',keys:['Ctrl+Shift+A']},
    {id:'selectionInvert',title:'Инвертировать выделение текущего кадра',category:'Выделение',keys:['Ctrl+Alt+Shift+I']},
    {id:'selectionModeReplace',title:'Режим выделения: заменить',category:'Выделение',keys:['Ctrl+Alt+Shift+1']},
    {id:'selectionModeAdd',title:'Режим выделения: добавить',category:'Выделение',keys:['Ctrl+Alt+Shift+2']},
    {id:'selectionModeSubtract',title:'Режим выделения: вычесть',category:'Выделение',keys:['Ctrl+Alt+Shift+3']},
    {id:'commandPalette',title:'Открыть командную палитру',category:'Окно',keys:['Ctrl+K']},
    {id:'settings',title:'Открыть настройки',category:'Окно',keys:['Ctrl+,']},
    {id:'help',title:'Справка по рабочим сочетаниям',category:'Окно',keys:['F1']},
    {id:'tool-select',title:'Перемещение / выделение',category:'Инструменты',keys:['V']},
    {id:'tool-brush',title:'Кисть',category:'Инструменты',keys:['B']},
    {id:'tool-pressure',title:'Кисть и переключить нажим',category:'Инструменты',keys:['Shift+B']},
    {id:'tool-pencil',title:'Карандаш',category:'Инструменты',keys:['N']},
    {id:'tool-eraser',title:'Ластик',category:'Инструменты',keys:['E']},
    {id:'tool-fill',title:'Заливка',category:'Инструменты',keys:['G']},
    {id:'tool-rect',title:'Прямоугольник',category:'Инструменты',keys:['R']},
    {id:'tool-roundrect',title:'Скругленный прямоугольник',category:'Инструменты',keys:['Shift+R']},
    {id:'tool-ellipse',title:'Эллипс',category:'Инструменты',keys:['O']},
    {id:'tool-line',title:'Линия',category:'Инструменты',keys:['L']},
    {id:'tool-triangle',title:'Треугольник',category:'Инструменты',keys:['Alt+Y']},
    {id:'tool-polygon',title:'Многоугольник',category:'Инструменты',keys:['Y']},
    {id:'tool-star',title:'Звезда',category:'Инструменты',keys:['Shift+Y']},
    {id:'tool-text',title:'Текст',category:'Инструменты',keys:['T']},
    {id:'tool-lasso',title:'Свободное лассо',category:'Инструменты',keys:['S']},
    {id:'tool-polygonLasso',title:'Полигональное рисование по точкам',category:'Инструменты',keys:[]},
    {id:'tool-quick',title:'Быстрое выделение кистью',category:'Инструменты',keys:['Shift+V']},
    {id:'tool-smartSplit',title:'Умное разделение объекта кистью',category:'Инструменты',keys:[]},
    {id:'tool-magic',title:'Волшебная палочка: выделить по диапазону цвета',category:'Инструменты',keys:['W']},
    {id:'tool-blur',title:'Размытие',category:'Инструменты',keys:[]},
    {id:'tool-eyedropper',title:'Пипетка',category:'Инструменты',keys:['I']},
    {id:'curveSmoothingToggle',title:'Включить / выключить сглаживание линий',category:'Рисование',keys:['Ctrl+Shift+L']},
    {id:'straightenSelectedStrokes',title:'Выпрямить выделенные штрихи',category:'Рисование',keys:['Ctrl+Alt+Shift+G']},
    {id:'opacity-10',title:'Непрозрачность объекта 10%',category:'Свойства',keys:['1']},
    {id:'opacity-20',title:'Непрозрачность объекта 20%',category:'Свойства',keys:['2']},
    {id:'opacity-30',title:'Непрозрачность объекта 30%',category:'Свойства',keys:['3']},
    {id:'opacity-40',title:'Непрозрачность объекта 40%',category:'Свойства',keys:['4']},
    {id:'opacity-50',title:'Непрозрачность объекта 50%',category:'Свойства',keys:['5']},
    {id:'opacity-60',title:'Непрозрачность объекта 60%',category:'Свойства',keys:['6']},
    {id:'opacity-70',title:'Непрозрачность объекта 70%',category:'Свойства',keys:['7']},
    {id:'opacity-80',title:'Непрозрачность объекта 80%',category:'Свойства',keys:['8']},
    {id:'opacity-90',title:'Непрозрачность объекта 90%',category:'Свойства',keys:['9']},
    {id:'opacity-100',title:'Непрозрачность объекта 100%',category:'Свойства',keys:['0']},
    {id:'zoom-fit',title:'Вписать холст в экран',category:'Вид',keys:['Ctrl+0']},
    {id:'zoom-actual',title:'Масштаб 100%',category:'Вид',keys:['Ctrl+Alt+1']},
    {id:'zoom-in',title:'Увеличить холст',category:'Вид',keys:['Ctrl+Alt+2']},
    {id:'zoom-out',title:'Уменьшить холст',category:'Вид',keys:['Ctrl+Alt+3']},
    {id:'grid-toggle',title:'Показать / скрыть сетку',category:'Вид',keys:['Ctrl+Shift+G']},
    {id:'addFrame',title:'Добавить кадр с копией текущего',category:'Анимация',keys:['F5']},
    {id:'copyFrame',title:'Копировать кадр в следующий',category:'Анимация',keys:['F6']},
    {id:'prevFrame',title:'Предыдущий кадр',category:'Анимация',keys:[',']},
    {id:'nextFrame',title:'Следующий кадр',category:'Анимация',keys:['.']},
    {id:'firstFrame',title:'Перейти к первому кадру',category:'Анимация',keys:['Home']},
    {id:'lastFrame',title:'Перейти к последнему кадру',category:'Анимация',keys:['End']},
    {id:'addKeyframe',title:'Добавить ключевой кадр активного слоя',category:'Анимация',keys:['K']},
    {id:'addBlankKeyframe',title:'Добавить пустой ключевой кадр активного слоя',category:'Анимация',keys:['Ctrl+Shift+K']},
    {id:'clearLayerFrame',title:'Очистить кадр активного слоя',category:'Анимация',keys:['Ctrl+Alt+Shift+K']},
    {id:'clearCanvasFrame',title:'Очистить весь кадр на всех слоях',category:'Анимация',keys:[]},
    {id:'frameMarker',title:'Добавить маркер кадра',category:'Анимация',keys:['Ctrl+Alt+,']},
    {id:'toggleLoop',title:'Включить / выключить зацикливание',category:'Анимация',keys:['Ctrl+Alt+L']},
    {id:'play',title:'Воспроизвести / пауза',category:'Анимация',keys:['Space']},
    {id:'onion',title:'Переключить onion skin',category:'Анимация',keys:['Shift+O']},
    {id:'addLayer',title:'Добавить слой',category:'Слои',keys:['Ctrl+Shift+N']},
    {id:'toggleLayerLock',title:'Заблокировать / разблокировать активный слой',category:'Слои',keys:['Ctrl+Alt+Shift+L']},
    {id:'rotateLeft',title:'Повернуть выделенное влево на 15°',category:'Трансформация',keys:['Alt+[']},
    {id:'rotateRight',title:'Повернуть выделенное вправо на 15°',category:'Трансформация',keys:['Alt+]']},
    {id:'fill',title:'Включить / выключить заливку выделенного или по умолчанию',category:'Фигура',keys:['Shift+F']},
    {id:'removeFill',title:'Удалить заливку у выделенного',category:'Фигура',keys:['Alt+F','Shift+Delete']},
    {id:'toggleStroke',title:'Включить / выключить обводку',category:'Фигура',keys:['Shift+K']},
    {id:'removeStroke',title:'Убрать обводку у выделенного',category:'Фигура',keys:['Alt+K']}
  ];
  const MAX_SHORTCUTS_PER_ACTION=1000, MAX_SHORTCUT_BINDINGS=2000;
  const SYSTEM_SHORTCUT_IDS=new Set(['save','saveAs','open','newProject','undo','redo','copy','cut','paste','delete','selectAll','deselect','help']);
  const SHORTCUT_MODES=['press','hold','double','long'];
  const SHORTCUT_CONTEXTS=['global','canvas','timeline','assistant'];
  let activeShortcutContext='global', pendingShortcutHolds=new Map(), lastShortcutPresses=new Map();
  let tool = 'select', zoom = 1, drawing = false, start = null, preview = null, movingObject = null, moveLast = null, movingDirty = false, selectedId = null, selectionMode='replace', currentFrame = 1, frameCount = 12, playing = false, onion = false, currentForumTopicId='';
  let spacePanning=false,panState=null,panOffset={x:0,y:0};
  let marquee = null, lassoSelection = null, quickSelection = null, smartSplitStroke = null, transformState = null, blurStroke = null, cloneStampSource=null,cloneStampStroke=null,nodeEditObjectId=null,nodeEditIndex=-1,nodeDrag=null;
  let layers = [{id:'layer-1',name:'Эскиз',visible:true,locked:false,opacity:100},{id:'layer-2',name:'Персонаж',visible:true,locked:false,opacity:100},{id:'layer-3',name:'Фон',visible:true,locked:false,opacity:100}], draggedLayerId=null;
  let layerOpacityById = new Map(layers.map(layer=>[layer.id,layer.opacity]));
  let activeLayer = 'layer-2', objects = [], history = [], redoStack = [], assets = [], imageCache = new Map(), imageAdjustmentCache=new WeakMap(), timelineMediaPlayers=new Map(), audioWaveforms=new Map(), audioWaveformJobs=new Map(), selectedIds = new Set(), clipboard = [], installedPlugins=[];
  let frameStates = {}, settings = {curve_smoothing:'off',smoothing_sensitivity:50,smoothing_jitter_threshold:6,magic_tolerance:32,quick_selection_size:48,smart_split_size:24,features:{},shortcuts:{},shortcut_enabled:{},shortcut_options:{},selection_channels:{},timeline_fps:12,onion_mode:'off',onion_frames:2,loop_enabled:true,loop_start:1,loop_end:12,playback_speed:1,tween_easing:'linear',motion_tween_duration:12,frame_markers:{},blank_keyframes:{},default_fill_enabled:true,fill_gradient_enabled:false,fill_gradient_type:'linear',fill_gradient_angle:0,fill_gradient_stops:[{offset:0,color:'#f0a36b'},{offset:100,color:'#e05d8a'}],fill_pattern:'none',fill_pattern_size:24,fill_pattern_color:'#e05d8a',color_swatches:['#f0a36b','#e05d8a','#20202a','#73c9a0','#579bea'],color_history:[],frame_quality_scale:1,brush_size:8,shape_stroke_width:4,fill_opacity:100,stroke_opacity:100,blur_radius:8,blur_type:'gaussian',brush_mode:'normal',brush_mask_source:'selected_shape',brush_mask_layer:'layer-2',stroke_color:'#f0a36b',fill_color:'#f0a36b',shadow_color:'#20202a',shadow_enabled:false}, recordingShortcut = null, paletteIndex = 0;
  Object.assign(settings,{background_color:'#fbfaf7',grid_enabled:false,grid_size:100,grid_snap_enabled:false,grid_diagonals_enabled:false,preview_quality:'balanced',curve_smoothing_enabled:false});
  let currentProjectId = null, currentProjectRole='owner', projectRevision = 0, apiReady = false, saveTimer = null, saveInFlight = false, savePending = false, projectDirty = false, saveBlocked = false;
  let multiplayerUserId = null;
  const strokeColor = $('strokeColor'), fillColor = $('fillColor');
  const colorIn = (hex) => {const n=parseInt(hex.slice(1),16);return `rgba(${n>>16},${(n>>8)&255},${n&255},1)`};
  const layerRenderCache=new Map(),frameObjectsCache=new Map(),blurredObjectCache=new Map(),MAX_LAYER_CACHE_BYTES=160*1024*1024,MAX_BLURRED_OBJECT_CACHE_BYTES=96*1024*1024;
  const MAX_WAVEFORM_SOURCE_CHARS=6*1024*1024,MAX_WAVEFORM_DECODE_BYTES=4*1024*1024,MAX_WAVEFORM_DURATION_SECONDS=60;
  const AUDIO_EXPORT_SAMPLE_RATE=44100,MAX_AUDIO_EXPORT_SECONDS=180,MAX_AUDIO_EXPORT_CLIPS=64,MAX_AUDIO_EXPORT_SOURCE_BYTES=64*1024*1024,MAX_AUDIO_EXPORT_DECODED_BYTES=64*1024*1024,MAX_AUDIO_EXPORT_AUTOMATION_POINTS=250000;
  const MAX_VIDEO_EXPORT_SECONDS=180,MAX_VIDEO_EXPORT_PIXELS=16_777_216;
  const MAX_CLONE_SOURCE_PIXELS=8_000_000,MAX_CLONE_PATCH_DATA_URL_CHARS=8_000_000,MAX_CLONE_TOTAL_DATA_URL_CHARS=16_000_000,MAX_CLONE_STROKES=64;
  let layerRenderCacheBytes=0,blurredObjectCacheBytes=0,layerRenderBuffer=null,pendingCanvasRender=null,strokeOpacityEditing=false,fillOpacityEditing=false,model3dEditing=false;
  function clearRenderCaches(){layerRenderCache.clear();frameObjectsCache.clear();layerRenderCacheBytes=0}
  function canReuseSceneCaches(){return !transformState&&!movingObject&&!objectOpacityEditing&&!strokeOpacityEditing&&!fillOpacityEditing&&!strokeWidthEditing&&!cornerRadiusEditing&&!colorEditControl&&!layerOpacityEditing&&!model3dEditing&&!objects.some(object=>object.type==='video'&&object.frame<=currentFrame&&currentFrame<object.frame+Math.max(1,Number(object.durationFrames)||1))}
  function canCacheFrameLayers(frameCountToCache=1){
    const visibleLayers=layers.filter(layer=>layer.visible).length;
    return canvas.width*canvas.height*4*visibleLayers*frameCountToCache<=MAX_LAYER_CACHE_BYTES
  }
  function canCacheOnionLayers(){
    const ghostFrames=Math.min(Math.max(0,frameCount-1),Math.max(1,Number(settings.onion_frames)||2)*2);
    return canCacheFrameLayers(ghostFrames+1)
  }
  function scheduleRender(){
    if(pendingCanvasRender!==null)return;
    pendingCanvasRender=requestAnimationFrame(()=>{pendingCanvasRender=null;render(false)})
  }
  function getLayerRenderBuffer(){
    if(!layerRenderBuffer)layerRenderBuffer=document.createElement('canvas');
    if(layerRenderBuffer.width!==canvas.width||layerRenderBuffer.height!==canvas.height){layerRenderBuffer.width=canvas.width;layerRenderBuffer.height=canvas.height}
    return layerRenderBuffer
  }
  function drawLayerContents(targetCtx,items,ghost,ghostMode,ghostOpacity,ghostColor){
    for(const item of items){
      if(item.isEraser||item.type==='eraser'){if(!ghost)drawEraserStroke(targetCtx,item)}
      else drawShape(targetCtx,item,ghost,ghostMode,ghostOpacity,ghostColor)
    }
  }
  function getLayerBitmap(frame,layerId,items,ghost,ghostMode,ghostOpacity,ghostColor){
    const opacity=Number(layerOpacityById.get(layerId)??100);
    const key=[frame,layerId,ghost?1:0,ghostMode,ghostOpacity,ghostColor,opacity,canvas.width,canvas.height].join('|');
    const ids=items.map(item=>item.id);
    let cached=layerRenderCache.get(key);
    if(cached&&cached.objectIds.length===ids.length&&cached.objectIds.every((id,index)=>id===ids[index])){
      layerRenderCache.delete(key);layerRenderCache.set(key,cached);return cached.canvas
    }
    if(cached){layerRenderCacheBytes-=cached.bytes;layerRenderCache.delete(key)}
    const bytes=canvas.width*canvas.height*4;
    while(layerRenderCache.size&&layerRenderCacheBytes+bytes>MAX_LAYER_CACHE_BYTES){
      const oldestKey=layerRenderCache.keys().next().value,oldest=layerRenderCache.get(oldestKey);
      layerRenderCache.delete(oldestKey);layerRenderCacheBytes-=oldest.bytes
    }
    const layerCanvas=document.createElement('canvas');layerCanvas.width=canvas.width;layerCanvas.height=canvas.height;
    drawLayerContents(layerCanvas.getContext('2d'),items,ghost,ghostMode,ghostOpacity,ghostColor);
    layerRenderCache.set(key,{canvas:layerCanvas,objectIds:ids,bytes});
    layerRenderCacheBytes+=bytes;
    return layerCanvas
  }
  function getBlurredObjectBitmap(object,effects,bounds,padding){
    const localPosition=value=>Math.round(value*16)/16;
    const pointBased=['stroke','blur','eraser'].includes(object.type);
    const localObject={...object,x:pointBased?0:localPosition(object.x-bounds.x),y:pointBased?0:localPosition(object.y-bounds.y),blurEffects:undefined};
    if(pointBased){delete localObject.x2;delete localObject.y2}
    else{
      if(object.x2!==undefined)localObject.x2=localPosition(object.x2-bounds.x);
      if(object.y2!==undefined)localObject.y2=localPosition(object.y2-bounds.y)
    }
    if(Array.isArray(object.points))localObject.points=object.points.map(point=>({...point,x:localPosition(point.x-bounds.x),y:localPosition(point.y-bounds.y)}));
    delete localObject.id;delete localObject.frame;delete localObject.generatedTween;delete localObject.locked;
    const localEffects=effects.map(effect=>({
      radius:Math.max(1,Math.min(80,Number(effect.radius)||8)),
      size:Math.max(1,Math.min(80,Number(effect.size)||8)),
      type:['gaussian','motion','surface'].includes(effect.type)?effect.type:'gaussian',
      strokes:effect.strokes.filter(points=>Array.isArray(points)&&points.length).map(points=>points.map(point=>({x:localPosition(point.x-bounds.x),y:localPosition(point.y-bounds.y)})))
    }));
    const image=object.type==='image'?imageCache.get(object.src):null;
    const key=JSON.stringify([localObject,localEffects,layerOpacityById.get(object.layer)??100,settings.shadow_color||'#20202a',document.fonts?.status||'',image?.complete?image.naturalWidth||0:0]);
    let cached=blurredObjectCache.get(key);
    if(cached){blurredObjectCache.delete(key);blurredObjectCache.set(key,cached);return cached.canvas}
    const width=Math.max(1,Math.ceil(bounds.w+padding*2)),height=Math.max(1,Math.ceil(bounds.h+padding*2));
    const objectCanvas=document.createElement('canvas');objectCanvas.width=width;objectCanvas.height=height;
    const objectContext=objectCanvas.getContext('2d');objectContext.translate(padding,padding);
    drawShapeBase(objectContext,localObject);
    objectContext.setTransform(1,0,0,1,0,0);
    for(const effect of localEffects){
      const blurredCanvas=document.createElement('canvas');blurredCanvas.width=width;blurredCanvas.height=height;
      const blurredContext=blurredCanvas.getContext('2d');
      if(effect.type==='motion'){
        blurredContext.filter=`blur(${Math.max(1,effect.radius*.45)}px)`;
        for(let offset=-effect.radius;offset<=effect.radius;offset+=Math.max(1,effect.radius/4)){
          blurredContext.globalAlpha=.16;
          blurredContext.drawImage(objectCanvas,offset*.35,0);
          blurredContext.drawImage(objectCanvas,0,offset*.35)
        }
        blurredContext.filter='none';blurredContext.globalAlpha=1
      }else{
        blurredContext.filter=`blur(${effect.type==='surface'?Math.max(1,effect.radius*.55):effect.radius}px)`;
        blurredContext.drawImage(objectCanvas,0,0);blurredContext.filter='none'
      }
      const maskCanvas=document.createElement('canvas');maskCanvas.width=width;maskCanvas.height=height;
      const maskContext=maskCanvas.getContext('2d');maskContext.translate(padding,padding);maskContext.beginPath();
      effect.strokes.forEach(points=>{
        maskContext.moveTo(points[0].x,points[0].y);points.slice(1).forEach(point=>maskContext.lineTo(point.x,point.y));
        if(points.length===1)maskContext.lineTo(points[0].x+.01,points[0].y+.01)
      });
      maskContext.strokeStyle='#fff';maskContext.shadowColor='#fff';maskContext.shadowBlur=Math.max(2,Math.min(12,effect.size*.25));maskContext.lineWidth=effect.size;maskContext.lineCap='round';maskContext.lineJoin='round';maskContext.stroke();
      blurredContext.globalCompositeOperation='destination-in';blurredContext.drawImage(maskCanvas,0,0);
      objectContext.globalCompositeOperation='destination-out';objectContext.drawImage(maskCanvas,0,0);
      objectContext.globalCompositeOperation='source-over';objectContext.drawImage(blurredCanvas,0,0)
    }
    const bytes=width*height*4;
    while(blurredObjectCache.size&&blurredObjectCacheBytes+bytes>MAX_BLURRED_OBJECT_CACHE_BYTES){
      const oldestKey=blurredObjectCache.keys().next().value,oldest=blurredObjectCache.get(oldestKey);
      blurredObjectCache.delete(oldestKey);blurredObjectCacheBytes-=oldest.bytes
    }
    blurredObjectCache.set(key,{canvas:objectCanvas,bytes});blurredObjectCacheBytes+=bytes;
    return objectCanvas
  }
  function syncTimelineControls(){
    settings.timeline_fps=Math.max(1,Math.min(60,Number(settings.timeline_fps)||12));
    settings.onion_frames=Math.max(1,Math.min(12,Number(settings.onion_frames)||2));
    settings.loop_start=Math.max(1,Math.min(frameCount,Number(settings.loop_start)||1));
    settings.loop_end=Math.max(settings.loop_start,Math.min(frameCount,Number(settings.loop_end)||frameCount));
    settings.playback_speed=[.25,.5,1,1.5,2].includes(Number(settings.playback_speed))?Number(settings.playback_speed):1;
    $('timelineFps').value=settings.timeline_fps;
    $('onionMode').value=settings.onion_mode||'off';
    $('onionFrames').value=settings.onion_frames;
    $('loopEnabled').checked=settings.loop_enabled!==false;
    $('loopStart').value=settings.loop_start;
    $('loopEnd').value=settings.loop_end;
    $('playbackSpeed').value=String(settings.playback_speed);
    $('tweenEasing').value=settings.tween_easing||'linear';
    settings.motion_tween_duration=Math.max(2,Math.min(500,Number(settings.motion_tween_duration)||12));
    $('tweenDuration').value=settings.motion_tween_duration;
    $('gradientEnabled').checked=settings.fill_gradient_enabled===true;
    $('gradientType').value=settings.fill_gradient_type==='radial'?'radial':'linear';
    $('gradientAngle').value=settings.fill_gradient_angle??0;
    renderGradientStops();
    onion=settings.onion_mode!=='off';
    $('onionButton').classList.toggle('enabled',onion);
  }
  function snapshot(){clearRenderCaches();history.push(JSON.stringify({objects,frameStates,frameCount,currentFrame,layers,settings}));if(history.length>60)history.shift();redoStack=[]}
  function projectData(){return {format:'FLOSK',format_version:1,schema_version:1,name:$('projectSwitcher').childNodes[0].textContent.trim(),width:canvas.width,height:canvas.height,fps:Number(settings.timeline_fps)||12,background:settings.background_color||'#fbfaf7',objects,layers,assets,frame_count:frameCount,frame_states:frameStates,settings}}
  function normalizeProjectFile(parsed){
    if(!parsed||typeof parsed!=='object')throw new Error('Файл проекта не является объектом JSON');
    let data;
    if(parsed.format==='FLOSK'){
      if(parsed.format_version!==1)throw new Error(`Неподдерживаемая версия FLOSK: ${parsed.format_version}`);
      data=parsed.project;
    }else if(parsed.format||parsed.format_version){
      throw new Error('Неизвестный формат FloxZert');
    }else data=parsed;
    if(!data||typeof data!=='object'||data.schema_version!==1)throw new Error('Неверная или неподдерживаемая схема проекта');
    if(!Array.isArray(data.objects)||!Array.isArray(data.layers))throw new Error('В проекте отсутствуют слои или объекты');
    if(!Number.isFinite(Number(data.width))||!Number.isFinite(Number(data.height)))throw new Error('Некорректный размер холста');
    return migrateLegacyCanvas(data);
  }
  function normalizeGradientStops(stops){
    if(!Array.isArray(stops))return [{offset:0,color:'#f0a36b'},{offset:100,color:'#e05d8a'}];
    const valid=stops.filter(stop=>stop&&Number.isFinite(Number(stop.offset))&&/^#[0-9a-f]{6}$/i.test(stop.color||'')).slice(0,16)
      .map(stop=>({offset:Math.max(0,Math.min(100,Number(stop.offset))),color:stop.color})).sort((a,b)=>a.offset-b.offset);
    return valid.length>=2?valid:[{offset:0,color:'#f0a36b'},{offset:100,color:'#e05d8a'}]
  }
  function validGradient(gradient){
    return gradient&&['linear','radial'].includes(gradient.type)&&Array.isArray(gradient.stops)&&gradient.stops.length>=2&&gradient.stops.length<=16&&
      (gradient.type==='radial'||(Number.isFinite(Number(gradient.angle))&&Math.abs(Number(gradient.angle))<=360))&&
      gradient.stops.every(stop=>stop&&Number.isFinite(Number(stop.offset))&&Number(stop.offset)>=0&&Number(stop.offset)<=100&&/^#[0-9a-f]{6}$/i.test(stop.color||''))
  }
  function normalizeSelectionChannels(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return {};
    const channels={};let totalIds=0;
    for(const [name,ids] of Object.entries(value)){
      if(Object.keys(channels).length>=100||typeof name!=='string'||!name.trim()||name.length>80||!Array.isArray(ids)||ids.length>10000)continue;
      const unique=[...new Set(ids.filter(id=>typeof id==='string'&&id.length>0&&id.length<=128))];
      if(totalIds+unique.length>50000)continue;
      channels[name]=unique;totalIds+=unique.length
    }
    return channels
  }
  function applyProjectData(data){
    const nextObjects=data.objects||[];
    nextObjects.forEach(object=>{
      if(object?.type==='model3d'&&object.geometry==='custom')window.FloxModel3DGeometry.validateMeshData(object.meshData)
    });
    clearRenderCaches();
    clearTimelineMediaPlayers();
    objects=nextObjects;
    objects.forEach(object=>{if(object.filter==='blur(5px)')delete object.filter});
    frameStates=data.frame_states||{};
    layers=(data.layers||layers).map(layer=>({...layer,opacity:layer.opacity??100}));
    assets=data.assets||[];
    frameCount=data.frame_count||12;
    settings={...settings,...(data.settings||{})};
    if(!data.settings?.timeline_fps&&data.fps)settings.timeline_fps=data.fps;
    settings.grid_size=[50,100,200,400].includes(Number(settings.grid_size))?Number(settings.grid_size):100;
    settings.frame_quality_scale=[1,2,3,4].includes(Number(settings.frame_quality_scale))?Number(settings.frame_quality_scale):1;
    settings.brush_size=Math.max(1,Math.min(80,Number(settings.brush_size)||8));
    settings.blur_radius=Math.max(1,Math.min(80,Number(settings.blur_radius)||8));
    settings.features=settings.features||{};
    settings.shortcuts=settings.shortcuts&&typeof settings.shortcuts==='object'&&!Array.isArray(settings.shortcuts)?settings.shortcuts:{};
    settings.shortcut_enabled=settings.shortcut_enabled&&typeof settings.shortcut_enabled==='object'&&!Array.isArray(settings.shortcut_enabled)?settings.shortcut_enabled:{};
    settings.shortcut_options=settings.shortcut_options&&typeof settings.shortcut_options==='object'&&!Array.isArray(settings.shortcut_options)?settings.shortcut_options:{};
    settings.selection_channels=normalizeSelectionChannels(settings.selection_channels);
    settings.frame_markers=settings.frame_markers||{};
    settings.blank_keyframes=settings.blank_keyframes||{};
    settings.fill_gradient_stops=normalizeGradientStops(settings.fill_gradient_stops);
    settings.fill_gradient_type=settings.fill_gradient_type==='radial'?'radial':'linear';
    settings.fill_gradient_angle=Math.max(-360,Math.min(360,Number(settings.fill_gradient_angle)||0));
    settings.curve_smoothing=['off','manual','light','strong','geometry','curves','straight','auto','flox_ai'].includes(settings.curve_smoothing)?settings.curve_smoothing:'off';
    settings.smoothing_sensitivity=Math.max(0,Math.min(100,Number(settings.smoothing_sensitivity)||0));
    settings.smoothing_jitter_threshold=Math.max(1,Math.min(30,Number(settings.smoothing_jitter_threshold)||6));
    settings.motion_tween_duration=Math.max(2,Math.min(500,Number(settings.motion_tween_duration)||12));
    settings.loop_end=Math.min(frameCount,Number(settings.loop_end)||frameCount);
    settings.loop_start=Math.min(settings.loop_end,Math.max(1,Number(settings.loop_start)||1));
    selectedIds.clear();
    selectedId=null;
    activeLayer=layers.find(layer=>!layer.locked)?.id||layers[0]?.id||'';
    $('projectSwitcher').childNodes[0].textContent=data.name||'Новый проект';
    $('documentProjectName').textContent=data.name||'Новый проект';
    $('smoothingMode').value=settings.curve_smoothing;
    $('smoothingSensitivity').value=settings.smoothing_sensitivity;
    $('smoothingSensitivityValue').textContent=`${settings.smoothing_sensitivity}%`;
    $('smoothingJitter').value=settings.smoothing_jitter_threshold;
    $('smoothingJitterValue').textContent=`${settings.smoothing_jitter_threshold} px`;
    syncTimelineControls();
    document.querySelectorAll('[data-feature]').forEach(input=>input.checked=Boolean(settings.features[input.dataset.feature]));
    renderShortcutList();renderSelectionChannels()
  }
  function updateSaveStatus(text,kind=''){
    const el=$('saveStatus');
    el.className=`save-status ${kind}`.trim();
    el.lastChild.textContent=` ${text}`;
    $('storageStatus').textContent=apiReady?(cloudApiBase?'Облако · синхронизация':'Python · SQLite · версии включены'):'Браузер · сохранение на устройстве'
  }
  function save(){projectDirty=true;try{localStorage.setItem('floxzert-project',JSON.stringify(projectData()));if(currentProjectId)localStorage.setItem('floxzert-project-id',currentProjectId)}catch(e){console.error('Local project cache could not be saved',e);updateSaveStatus('Локальное сохранение недоступно','error')}if(!apiReady)return;if(currentProjectRole==='viewer'){projectDirty=false;updateSaveStatus('Только просмотр · изменения не отправлены','error');return}if(saveBlocked){updateSaveStatus('Сохранение приостановлено — проверьте конфликт','error');return}clearTimeout(saveTimer);updateSaveStatus('Есть несохранённые изменения','saving');saveTimer=setTimeout(persistProject,400)}
  async function persistProject(){if(!apiReady||!currentProjectId||!projectDirty||saveBlocked)return;if(currentProjectRole==='viewer'){projectDirty=false;updateSaveStatus('Только просмотр · изменения не отправлены','error');return}if(saveInFlight){savePending=true;return}saveInFlight=true;savePending=false;projectDirty=false;const snapshot=projectData();try{const response=await fetch(`/api/projects/${encodeURIComponent(currentProjectId)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:snapshot,expected_revision:projectRevision})});const result=await response.json();if(response.status===409){projectDirty=true;saveBlocked=true;updateSaveStatus('Конфликт версий — сохранение остановлено','error');console.error('Project revision conflict',result);return}if(response.status===403){projectDirty=true;saveBlocked=true;updateSaveStatus('Нет прав на редактирование · изменения сохранены только в этом браузере','error');notify('Для этого проекта доступен только просмотр');return}if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);projectRevision=result.revision;updateSaveStatus('Все изменения сохранены')}catch(error){projectDirty=true;saveBlocked=true;updateSaveStatus('Ошибка сервера — данные в этом браузере','error');console.error('Project save failed',error)}finally{saveInFlight=false;if(savePending&&!saveBlocked){savePending=false;saveTimer=setTimeout(persistProject,100)}}}
  async function flushSave(){clearTimeout(saveTimer);while(saveInFlight)await new Promise(resolve=>setTimeout(resolve,25));if(saveBlocked)throw new Error('Сохранение заблокировано из-за конфликта или ошибки сервера');if(apiReady&&projectDirty)await persistProject();while(saveInFlight)await new Promise(resolve=>setTimeout(resolve,25));if(saveBlocked)throw new Error('Сохранение заблокировано из-за конфликта или ошибки сервера');if(apiReady&&projectDirty)await flushSave()}
  function load(){try{const p=JSON.parse(localStorage.getItem('floxzert-project')||'null');if(p)applyProjectData({...p,frame_count:p.frame_count||p.frameCount})}catch(e){console.error('Local project cache could not be loaded',e)}}
  function migrateLegacyCanvas(data){if(Number.isInteger(data.width))return data;const migrated=JSON.parse(JSON.stringify(data));for(const object of migrated.objects||[]){for(const key of ['x','y','x2','y2','width','textSize'])if(typeof object[key]==='number')object[key]*=2;for(const point of object.points||[]){point.x*=2;point.y*=2}}migrated.width=canvas.width;migrated.height=canvas.height;return migrated}
  async function initializeProjectStorage(){
    load();
    if(!cloudApiBase&&!desktopLocalAI&&!localDevelopmentHost){
      updateSaveStatus('Браузерный режим · проект хранится на этом устройстве');
      renderLayers();renderTimeline();render();
      return false;
    }
    try{
      const response=await fetch('/api/projects');
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const list=await response.json();
      const savedId=localStorage.getItem('floxzert-project-id');
      const selected=list.projects.find(project=>project.id===savedId)
        ||list.projects.find(project=>project.id===list.current_project_id)
        ||list.projects[0];
      if(!selected)throw new Error('Server returned no projects');
      const projectResponse=await fetch(`/api/projects/${encodeURIComponent(selected.id)}`);
      if(!projectResponse.ok)throw new Error(`HTTP ${projectResponse.status}`);
      const project=await projectResponse.json();
      const local=JSON.parse(localStorage.getItem('floxzert-project')||'null');
      const localData=local&&Array.isArray(local.objects)
        ?migrateLegacyCanvas({...projectData(),...local,name:local.name||project.data.name,frame_count:local.frame_count||local.frameCount||project.data.frame_count})
        :null;
      currentProjectId=project.id;
      currentProjectRole=project.role||selected.role||'owner';
      projectRevision=project.revision;
      projectDirty=false;
      saveBlocked=false;
      if(localData&&!project.data.objects.length&&currentProjectRole!=='viewer'){
        applyProjectData(localData);
        apiReady=true;
        projectDirty=true;
        await persistProject();
        if(saveBlocked||projectDirty)throw new Error('Local project could not be uploaded safely');
      }else if(cloudApiBase&&localData?.objects.length&&!list.projects.some(item=>item.id===savedId)&&currentProjectRole!=='viewer'){
        const importResponse=await fetch('/api/projects/import',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({data:localData})
        });
        const imported=await importResponse.json();
        if(!importResponse.ok)throw new Error(imported.error||`HTTP ${importResponse.status}`);
        currentProjectId=imported.id;
        currentProjectRole='owner';
        projectRevision=imported.revision;
        applyProjectData(imported.data);
        apiReady=true;
        localStorage.setItem('floxzert-project-id',currentProjectId);
        localStorage.setItem('floxzert-project',JSON.stringify(projectData()));
      }else{
        applyProjectData(project.data);
        apiReady=true;
        localStorage.setItem('floxzert-project-id',currentProjectId);
        localStorage.setItem('floxzert-project',JSON.stringify(projectData()));
      }
      updateSaveStatus('Все изменения сохранены');
      renderLayers();renderTimeline();render();
      return true;
    }catch(error){
      apiReady=false;
      console.warn('Project storage unavailable; keeping the local browser copy',error);
      updateSaveStatus(cloudApiBase?'Облако недоступно · данные в браузере':'Браузерный режим · сохранение на этом устройстве');
      renderLayers();renderTimeline();render();
      return false;
    }
  }
  function point(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
  function snapPoint(p){
    if(!settings.grid_snap_enabled)return p;
    const step=Math.max(10,Number(settings.grid_size)||100);
    const nearest={x:Math.round(p.x/step)*step,y:Math.round(p.y/step)*step};
    if(settings.grid_diagonals_enabled!==true)return nearest;
    let best=nearest,bestDistance=(p.x-nearest.x)**2+(p.y-nearest.y)**2;
    const cellX=Math.floor(p.x/step),cellY=Math.floor(p.y/step);
    for(let x=cellX-1;x<=cellX+1;x++)for(let y=cellY-1;y<=cellY+1;y++){
      const left=x*step,top=y*step,right=left+step,bottom=top+step;
      for(const [x1,y1,x2,y2] of [[left,top,right,bottom],[right,top,left,bottom]]){
        const dx=x2-x1,dy=y2-y1,lengthSquared=dx*dx+dy*dy;
        const t=Math.max(0,Math.min(1,((p.x-x1)*dx+(p.y-y1)*dy)/lengthSquared));
        const candidate={x:x1+t*dx,y:y1+t*dy};
        const distance=(p.x-candidate.x)**2+(p.y-candidate.y)**2;
        if(distance<bestDistance){best=candidate;bestDistance=distance}
      }
    }
    return best
  }
  function constrainLineEndpoint(origin,point){
    const dx=point.x-origin.x,dy=point.y-origin.y,distance=Math.hypot(dx,dy);
    const angleIndex=Math.round(Math.atan2(dy,dx)/(Math.PI/4)),direction=(angleIndex%8+8)%8;
    let constrainedX,constrainedY;
    if(settings.grid_snap_enabled){
      const step=Math.max(10,Number(settings.grid_size)||100);
      if(direction%2===0){
        const length=Math.round(distance/step)*step,vectors=[[1,0],[0,1],[-1,0],[0,-1]],[vx,vy]=vectors[(direction/2)%4];
        constrainedX=vx*length;constrainedY=vy*length
      }else{
        const cells=Math.round(distance/(step*Math.SQRT2)),vectors=[[1,1],[-1,1],[-1,-1],[1,-1]],[vx,vy]=vectors[(direction-1)/2];
        constrainedX=vx*cells*step;constrainedY=vy*cells*step
      }
    }else{
      const angle=direction*(Math.PI/4);
      constrainedX=Math.cos(angle)*distance;constrainedY=Math.sin(angle)*distance
    }
    return {x:origin.x+constrainedX,y:origin.y+constrainedY}
  }
  function drawGrid(){
    if(!settings.grid_enabled)return;
    const step=Math.max(10,Number(settings.grid_size)||100),majorStep=step*5;
    ctx.save();ctx.lineWidth=1;
    for(let x=0;x<=canvas.width;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.strokeStyle=x%majorStep===0?'rgba(25,65,112,.72)':'rgba(25,65,112,.38)';ctx.stroke()}
    for(let y=0;y<=canvas.height;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.strokeStyle=y%majorStep===0?'rgba(25,65,112,.72)':'rgba(25,65,112,.38)';ctx.stroke()}
    if(settings.grid_diagonals_enabled===true){
      ctx.beginPath();
      for(let x=0;x<canvas.width;x+=step)for(let y=0;y<canvas.height;y+=step){
        ctx.moveTo(x,y);ctx.lineTo(Math.min(x+step,canvas.width),Math.min(y+step,canvas.height));
        ctx.moveTo(Math.min(x+step,canvas.width),y);ctx.lineTo(x,Math.min(y+step,canvas.height));
      }
      ctx.strokeStyle='rgba(25,65,112,.2)';ctx.setLineDash([]);ctx.stroke()
    }
    ctx.restore()
  }
  function applyPreviewQuality(){
    const quality=settings.preview_quality||'balanced';
    ctx.imageSmoothingEnabled=quality!=='draft';ctx.imageSmoothingQuality=quality==='high'?'high':quality==='draft'?'low':'medium';
    canvas.style.imageRendering=quality==='draft'?'pixelated':'auto';
  }
  function currentObjects(frame=currentFrame){
    const canCache=canReuseSceneCaches(),cacheKey=`${frame}|${settings.tween_easing||'linear'}`;
    if(canCache&&frameObjectsCache.has(cacheKey)){
      const cached=frameObjectsCache.get(cacheKey);frameObjectsCache.delete(cacheKey);frameObjectsCache.set(cacheKey,cached);return cached
    }
    const visibleLayers=new Set(layers.filter(layer=>layer.visible).map(layer=>layer.id));
    const atFrame=objects.filter(o=>(o.frame===frame||isTimelineMedia(o)&&isMediaOnFrame(o,frame))&&visibleLayers.has(o.layer));
    const keyedTracks=new Set(atFrame.map(o=>o.trackId).filter(Boolean));
    const tracks=new Set(objects.filter(o=>o.trackId&&visibleLayers.has(o.layer)).map(o=>o.trackId));
    for(const trackId of tracks){
      if(keyedTracks.has(trackId))continue;
      const keys=objects.filter(o=>o.trackId===trackId&&visibleLayers.has(o.layer)).sort((a,b)=>a.frame-b.frame);
      let before=null,after=null;
      for(const key of keys){if(key.frame<frame)before=key;else if(key.frame>frame){after=key;break}}
      if(!before||!after||before.type!==after.type)continue;
      if(settings.blank_keyframes?.[before.layer]?.some(blankFrame=>blankFrame>before.frame&&blankFrame<=frame))continue;
      const linearAmount=(frame-before.frame)/(after.frame-before.frame);
      const amount=easeProgress(linearAmount,before.easing||settings.tween_easing||'linear');
      const tween={...before,id:`tween:${trackId}:${frame}`,frame,generatedTween:true};
      for(const key of ['x','y','x2','y2','width','opacity','textSize','rotation']){
        if(Number.isFinite(before[key])&&Number.isFinite(after[key]))tween[key]=before[key]+(after[key]-before[key])*amount;
      }
      if(Array.isArray(before.points)&&Array.isArray(after.points)&&before.points.length===after.points.length){
        tween.points=before.points.map((point,index)=>({...point,
          x:point.x+(after.points[index].x-point.x)*amount,
          y:point.y+(after.points[index].y-point.y)*amount
        }));
      }
      atFrame.push(tween);
    }
    const layerOrder=new Map(layers.map((layer,index)=>[layer.id,index]));
    if(canCache){frameObjectsCache.set(cacheKey,atFrame);while(frameObjectsCache.size>80)frameObjectsCache.delete(frameObjectsCache.keys().next().value)}
    return atFrame.sort((a,b)=>(layerOrder.get(b.layer)??-1)-(layerOrder.get(a.layer)??-1));
  }
  function easeProgress(value,easing){
    if(easing==='ease-in')return value*value;
    if(easing==='ease-out')return 1-(1-value)*(1-value);
    if(easing==='ease-in-out')return value<.5?2*value*value:1-Math.pow(-2*value+2,2)/2;
    return value;
  }
  function renderGradientStops(){
    const container=$('gradientStops');
    if(!container)return;
    container.replaceChildren();
    settings.fill_gradient_stops.forEach((stop,index)=>{
      const row=document.createElement('div');row.className='gradient-stop';
      const position=document.createElement('input');position.type='number';position.min=0;position.max=100;position.value=stop.offset;position.setAttribute('aria-label',`Позиция стопа ${index+1}`);
      position.oninput=()=>{stop.offset=Math.max(0,Math.min(100,Number(position.value)||0));save()};
      const color=document.createElement('input');color.type='color';color.value=stop.color;color.setAttribute('aria-label',`Цвет стопа ${index+1}`);
      color.oninput=()=>{stop.color=color.value;save();render()};
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.title='Удалить стоп';remove.disabled=settings.fill_gradient_stops.length<=2;
      remove.onclick=()=>{if(settings.fill_gradient_stops.length<=2)return;settings.fill_gradient_stops.splice(index,1);renderGradientStops();save();render()};
      row.append(position,color,remove);container.appendChild(row)
    })
  }
  function gradientForObject(){
    return {type:settings.fill_gradient_type==='radial'?'radial':'linear',angle:Math.max(-360,Math.min(360,Number(settings.fill_gradient_angle)||0)),stops:settings.fill_gradient_stops.map(stop=>({offset:Number(stop.offset),color:stop.color}))}
  }
  function patternForObject(){
    if(!['dots','grid','stripes','checker'].includes(settings.fill_pattern))return null;
    return {type:settings.fill_pattern,size:Math.max(8,Math.min(128,Number(settings.fill_pattern_size)||24)),color:settings.fill_pattern_color||'#e05d8a'}
  }
  function createPattern(c,o){
    const pattern=o.fillPattern||patternForObject();
    if(!pattern||!['dots','grid','stripes','checker'].includes(pattern.type))return null;
    const size=Math.max(8,Math.min(128,Number(pattern.size)||24));
    const tile=document.createElement('canvas');tile.width=size;tile.height=size;
    const tileContext=tile.getContext('2d');
    tileContext.fillStyle=o.fill||'#f0a36b';tileContext.fillRect(0,0,size,size);
    tileContext.strokeStyle=pattern.color||'#e05d8a';tileContext.fillStyle=pattern.color||'#e05d8a';
    if(pattern.type==='dots'){
      tileContext.beginPath();tileContext.arc(size/2,size/2,Math.max(2,size*.12),0,Math.PI*2);tileContext.fill()
    }else if(pattern.type==='grid'){
      tileContext.lineWidth=Math.max(1,size*.06);tileContext.beginPath();tileContext.moveTo(0,0);tileContext.lineTo(size,0);tileContext.moveTo(0,0);tileContext.lineTo(0,size);tileContext.stroke()
    }else if(pattern.type==='stripes'){
      tileContext.lineWidth=Math.max(2,size*.12);tileContext.beginPath();tileContext.moveTo(-size*.25,size);tileContext.lineTo(size*.75,0);tileContext.moveTo(size*.25,size);tileContext.lineTo(size*1.25,0);tileContext.stroke()
    }else if(pattern.type==='checker'){
      tileContext.fillRect(0,0,size/2,size/2);tileContext.fillRect(size/2,size/2,size/2,size/2)
    }
    return c.createPattern(tile,'repeat')
  }
  function setObjectFill(c,o,ghost,ghostMode,ghostColor){
    if(ghost&&ghostMode==='tinted'){c.fillStyle=ghostColor;return}
    if(ghost||['line','stroke','eraser','blur'].includes(o.type)){c.fillStyle=ghost&&ghostMode==='outline'?'transparent':(o.fill||'transparent');return}
    if(o.fillPattern){
      const pattern=createPattern(c,o);
      if(pattern){c.fillStyle=pattern;return}
    }
    if(!validGradient(o.fillGradient)){c.fillStyle=o.fill||'transparent';return}
    const bounds=objectBounds(o),cx=bounds.x+bounds.w/2,cy=bounds.y+bounds.h/2;
    if(o.fillGradient.type==='radial'){
      const radius=Math.max(1,Math.hypot(bounds.w,bounds.h)/2);
      c.fillStyle=c.createRadialGradient(cx,cy,0,cx,cy,radius)
    }else{
      const angle=(Number(o.fillGradient.angle)||0)*Math.PI/180;let dx=Math.cos(angle)*bounds.w/2,dy=Math.sin(angle)*bounds.h/2;
      if(Math.hypot(dx,dy)<.5)dx=.5;
      c.fillStyle=c.createLinearGradient(cx-dx,cy-dy,cx+dx,cy+dy)
    }
    o.fillGradient.stops.slice().sort((a,b)=>a.offset-b.offset).forEach(stop=>c.fillStyle.addColorStop(Math.max(0,Math.min(1,stop.offset/100)),stop.color))
  }
  function getAdjustedImage(image,object){
    const adjustments=object.imageAdjustments,lut=object.imageLut,api=window.FloxImageAdjustments;
    if(!api||(!api.hasAdjustments(adjustments)&&!lut))return image;
    const signature=`${object.src}:${JSON.stringify(adjustments)}`,cached=imageAdjustmentCache.get(object);
    if(cached?.signature===signature&&cached.lut===lut)return cached.canvas;
    const width=Math.max(1,image.naturalWidth||image.width),height=Math.max(1,image.naturalHeight||image.height),canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(image,0,0,width,height);
    const pixels=context.getImageData(0,0,width,height);
    api.apply(pixels.data,adjustments,width,height,lut);
    context.putImageData(pixels,0,0);
    imageAdjustmentCache.set(object,{signature,lut,canvas});
    return canvas
  }
  function getCachedImage(source){
    let image=imageCache.get(source);
    if(!image){
      image=new Image();image.onload=()=>{clearRenderCaches();render()};image.src=source;imageCache.set(source,image)
    }
    return image
  }
  function imageLocalPoint(object,position){
    const width=Number(object.x2)-Number(object.x),height=Number(object.y2)-Number(object.y);
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null;
    const centerX=(Number(object.x)+Number(object.x2))/2,centerY=(Number(object.y)+Number(object.y2))/2,radians=-(Number(object.rotation)||0)*Math.PI/180;
    const dx=position.x-centerX,dy=position.y-centerY;
    return {x:centerX+dx*Math.cos(radians)-dy*Math.sin(radians)-Number(object.x),y:centerY+dx*Math.sin(radians)+dy*Math.cos(radians)-Number(object.y)}
  }
  function imageWorldPoint(object,local){
    const x=Number(object.x)+local.x,y=Number(object.y)+local.y,centerX=(Number(object.x)+Number(object.x2))/2,centerY=(Number(object.y)+Number(object.y2))/2,radians=(Number(object.rotation)||0)*Math.PI/180;
    const dx=x-centerX,dy=y-centerY;
    return {x:centerX+dx*Math.cos(radians)-dy*Math.sin(radians),y:centerY+dx*Math.sin(radians)+dy*Math.cos(radians)}
  }
  function drawImageCloneStrokes(context,object){
    const width=Number(object.x2)-Number(object.x),height=Number(object.y2)-Number(object.y);
    if(width<=0||height<=0||!Array.isArray(object.cloneStrokes))return;
    for(const stroke of object.cloneStrokes){
      const patch=getCachedImage(stroke.src);
      if(!patch.complete||!patch.naturalWidth)continue;
      const scaleX=width/stroke.baseWidth,scaleY=height/stroke.baseHeight;
      context.drawImage(patch,object.x+stroke.x*scaleX,object.y+stroke.y*scaleY,stroke.width*scaleX,stroke.height*scaleY)
    }
  }
  function createCloneSourceSurface(object,width,height){
    const base=imageCache.get(object.src);
    if(!base?.complete||!base.naturalWidth)throw new Error('Дождитесь загрузки исходного изображения');
    const surface=document.createElement('canvas');surface.width=width;surface.height=height;
    const context=surface.getContext('2d',{willReadFrequently:true});
    context.drawImage(base,0,0,width,height);
    if(window.FloxImageAdjustments
      &&(window.FloxImageAdjustments.hasAdjustments(object.imageAdjustments)||object.imageLut)){
      const pixels=context.getImageData(0,0,width,height);
      window.FloxImageAdjustments.apply(pixels.data,object.imageAdjustments,width,height,object.imageLut);
      context.putImageData(pixels,0,0)
    }
    for(const stroke of object.cloneStrokes||[]){
      const patch=imageCache.get(stroke.src);
      if(!patch?.complete||!patch.naturalWidth)throw new Error('Дождитесь загрузки предыдущих мазков штампа');
      const scaleX=width/stroke.baseWidth,scaleY=height/stroke.baseHeight;
      context.drawImage(patch,stroke.x*scaleX,stroke.y*scaleY,stroke.width*scaleX,stroke.height*scaleY)
    }
    return surface
  }
  function finishCloneStamp(stroke){
    const object=stroke.object;
    if(!objects.includes(object)||object.src!==stroke.source)return;
    try{
      const baseWidth=Number(object.x2)-Number(object.x),baseHeight=Number(object.y2)-Number(object.y);
      if(!Number.isFinite(baseWidth)||!Number.isFinite(baseHeight)||baseWidth<=0||baseHeight<=0)throw new Error('Штамп клонирования поддерживает изображения с положительным размером');
      const width=Math.ceil(baseWidth),height=Math.ceil(baseHeight);
      if(width*height>MAX_CLONE_SOURCE_PIXELS)throw new Error('Для штампа клонирования уменьшите изображение до 8 мегапикселей или меньше');
      const sourceSurface=createCloneSourceSurface(object,width,height);
      const plan=window.FloxImageClone.createStrokePlan({points:stroke.points,sourcePoint:stroke.sourcePoint,imageWidth:width,imageHeight:height,brushSize:stroke.brushSize});
      const patch=window.FloxImageClone.renderStrokePatch(sourceSurface,plan);
      const source=patch.toDataURL('image/png');
      if(source.length>MAX_CLONE_PATCH_DATA_URL_CHARS)throw new Error('Фрагмент штампа слишком велик для проекта');
      const existing=Array.isArray(object.cloneStrokes)?object.cloneStrokes:[];
      if(existing.length>=MAX_CLONE_STROKES)throw new Error(`Для изображения достигнут лимит в ${MAX_CLONE_STROKES} мазков штампа`);
      const totalChars=existing.reduce((sum,item)=>sum+(typeof item.src==='string'?item.src.length:0),0);
      if(totalChars+source.length>MAX_CLONE_TOTAL_DATA_URL_CHARS)throw new Error('Мазки штампа превысили лимит хранения 16 МиБ для одного изображения');
      snapshot();
      object.cloneStrokes=[...existing,{x:plan.x,y:plan.y,width:plan.width,height:plan.height,baseWidth,baseHeight,src:source}];
      selectedIds=new Set([object.id]);selectedId=object.id;finishChange();notify('Мазок штампа сохранён в изображении')
    }catch(error){
      console.error('Could not apply clone-stamp stroke',error);
      notify(error.message||'Не удалось применить штамп клонирования')
    }
  }
  function isTimelineMedia(object){return object.type==='audio'||object.type==='video'}
  function isMediaOnFrame(object,frame){
    const duration=Math.max(1,Math.floor(Number(object.durationFrames)||1));
    return object.frame<=frame&&frame<object.frame+duration
  }
  function shadeModelColor(color,light){
    const match=/^#([0-9a-f]{6})$/i.exec(color||'');
    const value=match?parseInt(match[1],16):0x6ba5d9,factor=.42+light*.58;
    return `rgb(${Math.round((value>>16)*factor)},${Math.round(((value>>8)&255)*factor)},${Math.round((value&255)*factor)})`
  }
  function drawModel3d(c,object,ghost=false,ghostMode='normal',ghostColor=''){
    const bounds=objectBounds(object),centerX=bounds.x+bounds.w/2,centerY=bounds.y+bounds.h/2;
    const faces=window.FloxModel3DGeometry.project(object.geometry||'cube',{
      rotation:{x:object.rotationX??24,y:object.rotationY??38,z:object.rotationZ??0},depth:object.depth??1,meshData:object.meshData
    });
    const baseColor=ghost&&ghostMode!=='normal'?ghostColor:(object.fill||'#6ba5d9'),scale=Math.max(1,Math.min(bounds.w,bounds.h)*.43);
    c.lineWidth=Math.max(1,object.width||1.5);c.lineJoin='round';c.lineCap='round';
    for(const face of faces){
      c.beginPath();
      face.points.forEach((point,index)=>index?c.lineTo(centerX+point.x*scale,centerY-point.y*scale):c.moveTo(centerX+point.x*scale,centerY-point.y*scale));
      c.closePath();c.fillStyle=shadeModelColor(baseColor,face.light);c.strokeStyle=ghost&&ghostMode!=='normal'?ghostColor:(object.stroke||'#1d4166');c.fill();c.stroke()
    }
  }
  function drawShapeBase(c,o,ghost=false,ghostMode='normal',ghostOpacity=.15,ghostColor='',inheritedOpacity=1,layerOverride=null){
    if(o.type==='stroke'&&o.clipMaskCanvas&&!ghost){
      const bounds=objectBounds(o),padding=Math.ceil(Math.max(2,(o.width||8)/2+1));
      const left=Math.max(0,Math.floor(bounds.x-padding)),top=Math.max(0,Math.floor(bounds.y-padding));
      const right=Math.min(canvas.width,Math.ceil(bounds.x+bounds.w+padding)),bottom=Math.min(canvas.height,Math.ceil(bounds.y+bounds.h+padding));
      if(right<=left||bottom<=top)return;
      const cropped=document.createElement('canvas');cropped.width=right-left;cropped.height=bottom-top;
      const croppedContext=cropped.getContext('2d');croppedContext.translate(-left,-top);
      drawShapeBase(croppedContext,{...o,clipMaskCanvas:null,clipMaskData:null},ghost,ghostMode,ghostOpacity,ghostColor,inheritedOpacity,layerOverride);
      croppedContext.setTransform(1,0,0,1,0,0);croppedContext.globalCompositeOperation='destination-in';croppedContext.drawImage(o.clipMaskCanvas,-left,-top);
      c.drawImage(cropped,left,top);return
    }
    c.save();const bounds=objectBounds(o),cx=bounds.x+bounds.w/2,cy=bounds.y+bounds.h/2;
    if(o.rotation)c.translate(cx,cy),c.rotate(o.rotation*Math.PI/180),c.translate(-cx,-cy);
    const effectiveLayer=layerOverride??o.layer,layerOpacity=layerOpacityById.get(effectiveLayer)??100;
    c.globalAlpha=inheritedOpacity*(o.opacity??100)/100*layerOpacity/100*(ghost?ghostOpacity:1);const objectAlpha=c.globalAlpha;c.lineWidth=o.width||2;c.strokeStyle=ghost&&ghostMode!=='normal'?ghostColor:(o.stroke||'#24242a');setObjectFill(c,o,ghost,ghostMode,ghostColor);c.lineCap='round';c.lineJoin='round';
    c.setLineDash(o.dash==='dashed'?[9,6]:o.dash==='dotted'?[2,5]:[]);
    if(o.filter)c.filter=o.filter;
    if(!ghost&&o.shadowEnabled===true){c.shadowColor=o.shadowColor||settings.shadow_color||'#20202a';c.shadowBlur=12;c.shadowOffsetX=4;c.shadowOffsetY=4}
    if(o.type==='group'){
      const baseWidth=Math.max(1,Number(o.baseWidth)||bounds.w||1),baseHeight=Math.max(1,Number(o.baseHeight)||bounds.h||1);
      c.globalAlpha=1;c.translate(bounds.x,bounds.y);c.scale(bounds.w/baseWidth,bounds.h/baseHeight);
      const childOpacity=inheritedOpacity*(o.opacity??100)/100;
      (Array.isArray(o.children)?o.children:[]).forEach(child=>drawShape(c,child,ghost,ghostMode,ghostOpacity,ghostColor,childOpacity,effectiveLayer));
      c.restore();return
    }
    if(o.type==='stroke'||o.type==='eraser'||o.type==='blur'){if(o.type!=='stroke'||(o.strokeEnabled!==false&&o.width>0)){if(o.type==='stroke')c.globalAlpha*=Math.max(0,Math.min(100,Number(o.strokeOpacity??100)))/100;const points=o.points||[];c.strokeStyle=o.stroke;c.lineCap='round';c.lineJoin='round';if(o.pressureEnabled&&points.length>1){for(let i=1;i<points.length;i++){c.beginPath();c.moveTo(points[i-1].x,points[i-1].y);c.lineTo(points[i].x,points[i].y);c.lineWidth=(o.width||8)*Math.max(.08,((points[i-1].pressure??1)+(points[i].pressure??1))/2);c.stroke()}}else if(points.length){c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));if(points.length===1)c.lineTo(points[0].x+.01,points[0].y+.01);c.lineWidth=o.width||8;c.stroke()}}c.restore();return}
    if(o.type==='image'){
      const image=getCachedImage(o.src);
      if(image.complete&&image.naturalWidth){c.drawImage(getAdjustedImage(image,o),o.x,o.y,o.x2-o.x,o.y2-o.y);drawImageCloneStrokes(c,o)}
      c.restore();return
    }
    if(o.type==='video'){
      const video=!ghost?timelineMediaPlayers.get(o.id):null;
      if(video?.readyState>=2&&video.videoWidth&&video.videoHeight){c.drawImage(video,o.x,o.y,o.x2-o.x,o.y2-o.y);c.restore();return}
      c.fillStyle='#20222c';c.fillRect(o.x,o.y,o.x2-o.x,o.y2-o.y);c.fillStyle='#f0a36c';c.beginPath();const cx=(o.x+o.x2)/2,cy=(o.y+o.y2)/2;c.moveTo(cx-24,cy-32);c.lineTo(cx+36,cy);c.lineTo(cx-24,cy+32);c.closePath();c.fill();c.fillStyle='#d7d8df';c.font='18px Manrope';c.fillText(o.name||'Видео',o.x+12,o.y+28);c.restore();return
    }
    if(o.type==='audio'){
      const x=Math.min(o.x,o.x2),y=Math.min(o.y,o.y2),w=Math.abs(o.x2-o.x),h=Math.abs(o.y2-o.y),center=y+h/2;
      c.fillStyle='#292c36';c.fillRect(x,y,w,h);
      const waveform=audioWaveforms.get(o.id),peaks=waveform?.source===o.src?waveform.peaks:null;
      c.beginPath();
      if(Array.isArray(peaks)&&peaks.length){
        const bars=Math.max(1,Math.min(128,Math.floor(w/2))),step=w/bars;
        c.strokeStyle='#efa36c';c.lineWidth=Math.max(.75,Math.min(1.5,step*.7));
        for(let index=0;index<bars;index++){
          const first=Math.floor(index*peaks.length/bars),last=Math.max(first+1,Math.floor((index+1)*peaks.length/bars));
          let amplitude=0;
          for(let sample=first;sample<last;sample++)amplitude=Math.max(amplitude,peaks[sample]);
          const halfHeight=Math.max(1,amplitude*h*.44),px=x+(index+.5)*step;
          c.moveTo(px,center-halfHeight);c.lineTo(px,center+halfHeight)
        }
        c.stroke()
      }else{
        c.strokeStyle='#616875';c.lineWidth=1;c.moveTo(x+6,center);c.lineTo(x+w-6,center);c.stroke();
        const state=waveform?.source===o.src?waveform.state:'';
        const label=state==='loading'?'Анализ аудиоволны…':state==='limit'?'Аудиоволна недоступна (лимит 4 МиБ / 60 с)':state==='unsupported'?'Web Audio API недоступен':state==='error'?'Не удалось построить аудиоволну':'Аудио';
        c.fillStyle='#c1c4cc';c.font=`${Math.max(8,Math.min(11,h*.16))}px 'DM Sans',sans-serif`;c.textBaseline='top';c.fillText(label,x+8,y+6,Math.max(0,w-16))
      }
      c.restore();return
    }
    if(o.type==='model3d'){
      drawModel3d(c,o,ghost,ghostMode,ghostColor);c.restore();return
    }
    if(o.type==='text'){c.font=`${o.textSize||36}px Manrope, sans-serif`;c.textBaseline='top';if(o.fillEnabled!==false)setObjectFill(c,o,ghost,ghostMode,ghostColor);c.save();c.translate(o.x,o.y);c.scale(Math.max(.01,Number(o.textScaleX)||1),1);if(o.fillEnabled!==false){c.globalAlpha=objectAlpha*Math.max(0,Math.min(100,Number(o.fillOpacity??100)))/100;c.fillText(o.text||'Текст',0,0)}if(o.strokeEnabled!==false&&o.width>0){c.globalAlpha=objectAlpha*Math.max(0,Math.min(100,Number(o.strokeOpacity??100)))/100;c.strokeText(o.text||'Текст',0,0)}c.restore();c.restore();return}
    c.beginPath();
    const x=Math.min(o.x,o.x2),y=Math.min(o.y,o.y2),w=Math.abs(o.x2-o.x),h=Math.abs(o.y2-o.y);
    if(o.type==='rect'||o.type==='roundrect'){
      const defaultRadius=o.type==='roundrect'?18:0,radius=Math.max(0,Number(o.cornerRadius??defaultRadius)||0),r=Math.min(radius,w/2,h/2);
      if(r>0)c.roundRect(x,y,w,h,r);else c.rect(x,y,w,h)
    }
    else if(o.type==='ellipse')c.ellipse((o.x+o.x2)/2,(o.y+o.y2)/2,w/2,h/2,0,0,Math.PI*2);
    else if(o.type==='line'){c.moveTo(o.x,o.y);c.lineTo(o.x2,o.y2)}
    else if(o.type==='polygon'&&polygonRings(o).length){
      polygonRings(o).forEach(ring=>{
        if(!ring.length)return;
        c.moveTo(ring[0].x,ring[0].y);
        for(let index=0;index<ring.length;index++){
          const start=ring[index],end=ring[(index+1)%ring.length];
          if(start.outHandle||end.inHandle)c.bezierCurveTo(
            start.x+(start.outHandle?.x||0),start.y+(start.outHandle?.y||0),
            end.x+(end.inHandle?.x||0),end.y+(end.inHandle?.y||0),end.x,end.y
          );
          else c.lineTo(end.x,end.y)
        }
        c.closePath()
      })
    }
    else if(o.type==='triangle'||o.type==='polygon'||o.type==='star'){let sides=o.type==='triangle'?3:o.type==='star'?10:6;let cx=(o.x+o.x2)/2,cy=(o.y+o.y2)/2,rx=w/2,ry=h/2;for(let i=0;i<sides;i++){let a=-Math.PI/2+i*Math.PI*2/sides,r=o.type==='star'&&i%2===1?.43:1,px=cx+Math.cos(a)*rx*r,py=cy+Math.sin(a)*ry*r;i?c.lineTo(px,py):c.moveTo(px,py)}c.closePath()}
    if(o.type!=='line'&&o.fillEnabled!==false&&o.fill&&o.fill!=='transparent'){c.globalAlpha=objectAlpha*Math.max(0,Math.min(100,Number(o.fillOpacity??100)))/100;c.fill(o.type==='polygon'?'evenodd':'nonzero')}
    if(o.strokeEnabled!==false&&o.stroke&&o.width>0){c.globalAlpha=objectAlpha*Math.max(0,Math.min(100,Number(o.strokeOpacity??100)))/100;c.stroke()}
    c.restore();
  }
  function drawShape(c,o,ghost=false,ghostMode='normal',ghostOpacity=.15,ghostColor='',inheritedOpacity=1,layerOverride=null){
    const effects=ghost?[]:(Array.isArray(o.blurEffects)?o.blurEffects:[]).filter(effect=>Array.isArray(effect.strokes)&&effect.strokes.some(points=>Array.isArray(points)&&points.length));
    if(!effects.length){drawShapeBase(c,o,ghost,ghostMode,ghostOpacity,ghostColor,inheritedOpacity,layerOverride);return}
    const bounds=objectBounds(o);
    const padding=Math.ceil(Math.max(...effects.map(effect=>Math.max(1,Math.min(80,Number(effect.radius)||8))*3+Math.max(1,Math.min(80,Number(effect.size)||8))/2))+24);
    const objectToDraw=layerOverride===null||layerOverride===o.layer?o:{...o,layer:layerOverride};
    const objectCanvas=getBlurredObjectBitmap(objectToDraw,effects,bounds,padding);
    c.save();c.globalAlpha=inheritedOpacity;c.drawImage(objectCanvas,bounds.x-padding,bounds.y-padding);c.restore()
  }
  function rotationControlLayout(x,y,w){
    const rect=canvas.getBoundingClientRect(),unit=rect.width?canvas.width/rect.width:1;
    const radius=14*unit,centerX=x+w/2,groupHalfWidth=54*unit;
    const groupX=Math.max(groupHalfWidth,Math.min(canvas.width-groupHalfWidth,centerX));
    const controlY=Math.max(20*unit,y-50*unit);
    return {
      unit,
      radius,
      left:{x:groupX-40*unit,y:controlY},
      rotate:{x:groupX,y:controlY},
      right:{x:groupX+40*unit,y:controlY},
      anchor:{x:centerX,y},
      connectorEnd:{x:groupX,y:controlY+radius}
    };
  }
  function drawRotationControl(position,glyph,fill,unit){
    ctx.beginPath();ctx.arc(position.x,position.y,14*unit,0,Math.PI*2);
    ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle='#a8d7ff';ctx.lineWidth=2*unit;ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.font=`bold ${21*unit}px "Segoe UI Symbol",sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(glyph,position.x,position.y);
  }
  function drawEraserStroke(c,o){
    const points=o.points||[];
    if(!points.length)return;
    c.save();c.globalCompositeOperation='destination-out';c.strokeStyle='#000';c.lineCap='round';c.lineJoin='round';
    if(o.pressureEnabled&&points.length>1){
      for(let i=1;i<points.length;i++){c.beginPath();c.moveTo(points[i-1].x,points[i-1].y);c.lineTo(points[i].x,points[i].y);c.lineWidth=(o.width||8)*Math.max(.08,((points[i-1].pressure??1)+(points[i].pressure??1))/2);c.stroke()}
    }else{
      c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
      if(points.length===1)c.lineTo(points[0].x+.01,points[0].y+.01);
      c.lineWidth=o.width||8;c.stroke()
    }
    c.restore()
  }
  function makeBrushMaskObject(object){
    const copy=JSON.parse(JSON.stringify(object));
    copy.layer='__brush-mask';copy.opacity=100;copy.shadowEnabled=false;delete copy.shadowColor;delete copy.filter;delete copy.blurEffects;
    if(copy.type==='group')copy.children=(Array.isArray(copy.children)?copy.children:[]).map(makeBrushMaskObject);
    else if(['rect','roundrect','ellipse','triangle','polygon','star','text'].includes(copy.type)){
      copy.fill='#ffffff';copy.fillEnabled=true;copy.fillGradient=undefined;copy.strokeEnabled=false;copy.width=0
    }else if(copy.type==='image'){
      copy.strokeEnabled=false;copy.width=0
    }else{
      copy.stroke='#ffffff';copy.fillEnabled=false
    }
    return copy
  }
  function pixelColorDistanceSquared(data,index,red,green,blue){
    const offset=index*4,dr=data[offset]-red,dg=data[offset+1]-green,db=data[offset+2]-blue;
    return dr*dr+dg*dg+db*db
  }
  function floodFillColorRegion(data,width,height,startX,startY,tolerance=36,connectDiagonals=false){
    if(startX<0||startY<0||startX>=width||startY>=height)return null;
    const size=width*height,startIndex=startY*width+startX,seedIndex=startIndex*4;
    const seedR=data[seedIndex],seedG=data[seedIndex+1],seedB=data[seedIndex+2];
    const toleranceSquared=tolerance*tolerance*3,visited=new Uint8Array(size),stack=new Uint32Array(size);
    const matches=index=>pixelColorDistanceSquared(data,index,seedR,seedG,seedB)<=toleranceSquared;
    let stackLength=0,regionSize=0,minX=width,minY=height,maxX=-1,maxY=-1;
    let touchesTop=false,touchesBottom=false,touchesLeft=false,touchesRight=false;
    stack[stackLength++]=startIndex;visited[startIndex]=1;
    while(stackLength){
      const index=stack[--stackLength],x=index%width,y=(index/width)|0;
      regionSize++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      if(x===0)touchesLeft=true;if(x===width-1)touchesRight=true;if(y===0)touchesTop=true;if(y===height-1)touchesBottom=true;
      if(connectDiagonals){
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          if(!dx&&!dy)continue;
          const nx=x+dx,ny=y+dy;
          if(nx<0||nx>=width||ny<0||ny>=height)continue;
          const neighbor=ny*width+nx;
          if(!visited[neighbor]&&matches(neighbor)){visited[neighbor]=1;stack[stackLength++]=neighbor}
        }
      }else{
        if(x>0&&!visited[index-1]&&matches(index-1)){visited[index-1]=1;stack[stackLength++]=index-1}
        if(x<width-1&&!visited[index+1]&&matches(index+1)){visited[index+1]=1;stack[stackLength++]=index+1}
        if(y>0&&!visited[index-width]&&matches(index-width)){visited[index-width]=1;stack[stackLength++]=index-width}
        if(y<height-1&&!visited[index+width]&&matches(index+width)){visited[index+width]=1;stack[stackLength++]=index+width}
      }
    }
    return {visited,regionSize,minX,minY,maxX,maxY,touchesTop,touchesBottom,touchesLeft,touchesRight,seedR,seedG,seedB}
  }
  function closedRegionBrushMask(point){
    const width=canvas.width,height=canvas.height,size=width*height,startX=Math.floor(point.x),startY=Math.floor(point.y);
    if(startX<0||startY<0||startX>=width||startY>=height)throw new Error('Начните мазок внутри холста');
    const frameObjects=currentObjects().filter(object=>layers.find(layer=>layer.id===object.layer)?.visible!==false);
    const scene=document.createElement('canvas');scene.width=width;scene.height=height;
    const sceneContext=scene.getContext('2d',{willReadFrequently:true});
    sceneContext.fillStyle=settings.background_color||'#fbfaf7';sceneContext.fillRect(0,0,width,height);
    renderFrameObjects(sceneContext,frameObjects);
    const pixels=sceneContext.getImageData(0,0,width,height).data,region=floodFillColorRegion(pixels,width,height,startX,startY,36,true);
    if(!region||region.regionSize<16)throw new Error('В этой точке нет замкнутой области');
    if(region.touchesTop||region.touchesBottom||region.touchesLeft||region.touchesRight||region.regionSize>size*.85)throw new Error('Область открыта или касается края холста — замкните контур');
    const mask=document.createElement('canvas');mask.width=width;mask.height=height;
    const maskContext=mask.getContext('2d'),imageData=maskContext.createImageData(width,height);
    for(let index=0;index<size;index++)if(region.visited[index])imageData.data[index*4+3]=255;
    maskContext.putImageData(imageData,0,0);return mask
  }
  function createBrushClipMask(point){
    const width=canvas.width,height=canvas.height,source=settings.brush_mask_source;
    const mask=document.createElement('canvas');mask.width=width;mask.height=height;
    const maskContext=mask.getContext('2d',{willReadFrequently:true});
    if(source==='selected_shape'){
      const selection=currentObjects().filter(object=>selectedIds.has(object.id));
      if(!selection.length)throw new Error('Сначала выделите фигуру для ограничения кисти');
      selection.forEach(object=>drawShapeBase(maskContext,makeBrushMaskObject(object)))
    }else if(source==='closed_lines'){
      const region=closedRegionBrushMask(point);maskContext.drawImage(region,0,0)
    }else if(source==='layer_alpha'){
      const layerId=settings.brush_mask_layer||activeLayer,layer=layers.find(item=>item.id===layerId);
      if(!layer||layer.visible===false)throw new Error('Выберите видимый слой-маску');
      const items=currentObjects().filter(object=>object.layer===layerId);
      if(!items.length)throw new Error('На выбранном слое-маске нет объектов');
      maskContext.drawImage(getLayerBitmap(currentFrame,layerId,items,false,'normal',1,''))
    }else throw new Error('Неизвестный источник маски кисти');
    const pixels=maskContext.getImageData(0,0,width,height);
    let hasMask=false;
    for(let offset=3;offset<pixels.data.length;offset+=4){
      const alpha=pixels.data[offset];
      if(alpha>0)hasMask=true;
      pixels.data[offset]=settings.brush_mode==='outside'?255-alpha:alpha
    }
    if(!hasMask)throw new Error('Источник маски пуст');
    maskContext.putImageData(pixels,0,0);
    const dataUrl=mask.toDataURL('image/png');
    if(dataUrl.length>12000000)throw new Error('Маска слишком велика для сохранения мазка');
    return {canvas:mask,dataUrl}
  }
  function rasterizeClippedStroke(stroke){
    const bounds=objectBounds(stroke),padding=Math.ceil(Math.max(2,(stroke.width||8)/2+1));
    const left=Math.max(0,Math.floor(bounds.x-padding)),top=Math.max(0,Math.floor(bounds.y-padding));
    const right=Math.min(canvas.width,Math.ceil(bounds.x+bounds.w+padding)),bottom=Math.min(canvas.height,Math.ceil(bounds.y+bounds.h+padding));
    const width=right-left,height=bottom-top;
    if(width<1||height<1)throw new Error('Мазок находится за пределами холста');
    const output=document.createElement('canvas');output.width=width;output.height=height;
    const outputContext=output.getContext('2d');
    outputContext.translate(-left,-top);
    drawShapeBase(outputContext,{...stroke,layer:'__brush-raster',opacity:100,clipMaskCanvas:null,clipMaskData:null});
    outputContext.setTransform(1,0,0,1,0,0);
    outputContext.globalCompositeOperation='destination-in';
    outputContext.drawImage(stroke.clipMaskCanvas,-left,-top);
    const src=output.toDataURL('image/png');
    if(src.length>12000000)throw new Error('Мазок слишком велик для сохранения после ограничения');
    return {id:stroke.id,type:'image',src,x:left,y:top,x2:right,y2:bottom,opacity:stroke.opacity??100,strokeEnabled:false,width:0,layer:stroke.layer,frame:stroke.frame}
  }
  function renderFrameObjects(targetCtx,frameObjects,previewObject=null,ghost=false,ghostMode='normal',ghostOpacity=.15,ghostColor='',frame=currentFrame){
    const layerOrder=new Map(layers.map((layer,index)=>[layer.id,index])),groups=new Map();
    const ordered=[...frameObjects].sort((a,b)=>(layerOrder.get(b.layer)??-1)-(layerOrder.get(a.layer)??-1));
    ordered.forEach(item=>{if(!groups.has(item.layer))groups.set(item.layer,[]);groups.get(item.layer).push(item)});
    const layerIds=[...groups.keys()];
    if(previewObject&&!groups.has(previewObject.layer))layerIds.push(previewObject.layer);
    layerIds.sort((a,b)=>(layerOrder.get(b)??-1)-(layerOrder.get(a)??-1));
    const useCache=canReuseSceneCaches()&&(ghost?canCacheOnionLayers():canCacheFrameLayers());
    for(const layerId of layerIds){
      const items=groups.get(layerId)||[],previewOnLayer=previewObject?.layer===layerId,previewEraser=previewOnLayer&&(previewObject.isEraser||previewObject.type==='eraser');
      if(useCache){
        const layerBitmap=getLayerBitmap(frame,layerId,items,ghost,ghostMode,ghostOpacity,ghostColor);
        if(previewEraser){
          const buffer=getLayerRenderBuffer(),bufferCtx=buffer.getContext('2d');
          bufferCtx.clearRect(0,0,buffer.width,buffer.height);bufferCtx.drawImage(layerBitmap,0,0);drawEraserStroke(bufferCtx,previewObject);targetCtx.drawImage(buffer,0,0)
        }else{
          targetCtx.drawImage(layerBitmap,0,0);
          if(previewOnLayer)drawShape(targetCtx,previewObject,ghost,ghostMode,ghostOpacity,ghostColor)
        }
      }else if(items.some(item=>item.isEraser||item.type==='eraser')||previewEraser){
        const buffer=getLayerRenderBuffer(),bufferCtx=buffer.getContext('2d');
        bufferCtx.clearRect(0,0,buffer.width,buffer.height);drawLayerContents(bufferCtx,items,ghost,ghostMode,ghostOpacity,ghostColor);
        if(previewEraser)drawEraserStroke(bufferCtx,previewObject);
        targetCtx.drawImage(buffer,0,0);
        if(previewOnLayer&&!previewEraser)drawShape(targetCtx,previewObject,ghost,ghostMode,ghostOpacity,ghostColor)
      }else{
        drawLayerContents(targetCtx,items,ghost,ghostMode,ghostOpacity,ghostColor);
        if(previewOnLayer)drawShape(targetCtx,previewObject,ghost,ghostMode,ghostOpacity,ghostColor)
      }
    }
  }
  function render(syncControls=true){
    if(pendingCanvasRender!==null){cancelAnimationFrame(pendingCanvasRender);pendingCanvasRender=null}
    syncTimelineMedia(currentFrame,playing);
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle=settings.background_color||'#fbfaf7';ctx.fillRect(0,0,canvas.width,canvas.height);drawGrid();
    if(onion){
      const mode=settings.onion_mode||'normal',count=Number(settings.onion_frames)||2;
      for(let distance=count;distance>=1;distance--){
        const opacity=mode==='outline'?.8:.2/distance;
        if(currentFrame-distance>=1)renderFrameObjects(ctx,currentObjects(currentFrame-distance),null,true,mode,opacity,mode==='tinted'?'#f06b8d':'#579bea',currentFrame-distance);
        if(currentFrame+distance<=frameCount)renderFrameObjects(ctx,currentObjects(currentFrame+distance),null,true,mode,opacity,mode==='tinted'?'#50d2c2':'#579bea',currentFrame+distance);
      }
    }
    renderFrameObjects(ctx,currentObjects(),preview,false,'normal',.15,'',currentFrame);
    if(blurStroke?.points.length){
      ctx.save();ctx.beginPath();ctx.moveTo(blurStroke.points[0].x,blurStroke.points[0].y);
      blurStroke.points.slice(1).forEach(point=>ctx.lineTo(point.x,point.y));
      if(blurStroke.points.length===1)ctx.lineTo(blurStroke.points[0].x+.01,blurStroke.points[0].y+.01);
      ctx.strokeStyle='rgba(22,119,210,.7)';ctx.lineWidth=Math.max(1,Number($('brushSize').value)||8);ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();ctx.restore()
    }
    if(tool==='cloneStamp'&&cloneStampSource){
      const sourceImage=objects.find(object=>object.id===cloneStampSource.imageId&&object.src===cloneStampSource.source);
      if(sourceImage){
        const sourcePosition=imageWorldPoint(sourceImage,cloneStampSource),radius=Math.max(1,Number($('brushSize').value)||8)/2;
        ctx.save();ctx.strokeStyle='#52d4c3';ctx.fillStyle='rgba(22,119,210,.25)';ctx.lineWidth=1.5;
        ctx.beginPath();ctx.arc(sourcePosition.x,sourcePosition.y,radius,0,Math.PI*2);ctx.stroke();
        ctx.beginPath();ctx.moveTo(sourcePosition.x-5,sourcePosition.y);ctx.lineTo(sourcePosition.x+5,sourcePosition.y);ctx.moveTo(sourcePosition.x,sourcePosition.y-5);ctx.lineTo(sourcePosition.x,sourcePosition.y+5);ctx.stroke();ctx.restore()
      }
    }
    if(cloneStampStroke?.worldPoints.length){
      const points=cloneStampStroke.worldPoints,last=points[points.length-1],radius=cloneStampStroke.brushSize/2;
      ctx.save();ctx.strokeStyle='rgba(82,212,195,.55)';ctx.lineWidth=cloneStampStroke.brushSize;ctx.lineCap='round';ctx.lineJoin='round';
      ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);points.slice(1).forEach(point=>ctx.lineTo(point.x,point.y));
      if(points.length===1)ctx.lineTo(points[0].x+.01,points[0].y+.01);ctx.stroke();
      ctx.strokeStyle='#52d4c3';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(last.x,last.y,radius,0,Math.PI*2);ctx.stroke();ctx.restore()
    }
    if(quickSelection?.points.length){
      const points=quickSelection.points,size=Math.max(10,Math.min(200,Number(settings.quick_selection_size)||48));
      ctx.save();ctx.beginPath();
      if(points.length===1)ctx.arc(points[0].x,points[0].y,size/2,0,Math.PI*2);
      else{ctx.moveTo(points[0].x,points[0].y);points.slice(1).forEach(point=>ctx.lineTo(point.x,point.y))}
      ctx.strokeStyle='rgba(22,119,210,.65)';ctx.fillStyle='rgba(22,119,210,.16)';ctx.lineWidth=size;ctx.lineCap='round';ctx.lineJoin='round';
      if(points.length===1)ctx.fill();else ctx.stroke();
      ctx.setLineDash([4,3]);ctx.strokeStyle='#1677d2';ctx.lineWidth=1.5;ctx.stroke();ctx.restore()
    }
    if(smartSplitStroke?.points.length){
      const points=smartSplitStroke.points,size=Math.max(4,Math.min(100,Number(settings.smart_split_size)||24));
      ctx.save();ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);points.slice(1).forEach(point=>ctx.lineTo(point.x,point.y));
      if(points.length===1)ctx.lineTo(points[0].x+.01,points[0].y+.01);
      ctx.strokeStyle='rgba(225,91,66,.72)';ctx.lineWidth=size;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();ctx.setLineDash([5,4]);ctx.strokeStyle='#a93f32';ctx.lineWidth=1.5;ctx.stroke();ctx.restore()
    }
    for(const id of (selectedIds.size?selectedIds:(selectedId?[selectedId]:[]))){
      const o=objects.find(x=>x.id===id)||currentObjects().find(x=>x.id===id);
      if(!o)continue;
      const b=objectBounds(o),pad=6,x=b.x-pad,y=b.y-pad,w=b.w+pad*2,h=b.h+pad*2;
      ctx.save();ctx.translate(b.x+b.w/2,b.y+b.h/2);ctx.rotate((o.rotation||0)*Math.PI/180);ctx.translate(-(b.x+b.w/2),-(b.y+b.h/2));
      ctx.setLineDash([5,4]);ctx.strokeStyle='#4da3ff';ctx.lineWidth=1.5;ctx.strokeRect(x,y,w,h);ctx.setLineDash([]);
      const handles=[['nw',x,y],['n',x+w/2,y],['ne',x+w,y],['e',x+w,y+h/2],['se',x+w,y+h],['s',x+w/2,y+h],['sw',x,y+h],['w',x,y+h/2]];
      handles.forEach(([name,hx,hy])=>{ctx.fillStyle='#ffffff';ctx.strokeStyle='#1677d2';ctx.lineWidth=1;ctx.beginPath();ctx.rect(hx-5,hy-5,10,10);ctx.fill();ctx.stroke()});
      const controls=rotationControlLayout(x,y,w);
      if(controls.connectorEnd.y<controls.anchor.y){
        ctx.beginPath();ctx.moveTo(controls.anchor.x,controls.anchor.y);ctx.lineTo(controls.connectorEnd.x,controls.connectorEnd.y);
        ctx.strokeStyle='#1677d2';ctx.lineWidth=Math.max(1,canvas.width/canvas.getBoundingClientRect().width);ctx.setLineDash([]);ctx.stroke();
      }
      drawRotationControl(controls.left,'↶','#17466b',controls.unit);
      drawRotationControl(controls.rotate,'↻','#8b542f',controls.unit);
      drawRotationControl(controls.right,'↷','#17466b',controls.unit);
      ctx.restore();
    }
    canvas.title=selectedIds.size?'↶ и ↷ поворачивают выделение на 15°. Перетаскивайте ↻ для свободного поворота.':'';
    if(marquee){ctx.save();ctx.setLineDash([5,4]);ctx.strokeStyle='#1677d2';ctx.fillStyle='rgba(22,119,210,.10)';const x=Math.min(marquee.start.x,marquee.end.x),y=Math.min(marquee.start.y,marquee.end.y),w=Math.abs(marquee.end.x-marquee.start.x),h=Math.abs(marquee.end.y-marquee.start.y);ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);ctx.restore()}
    if(lassoSelection?.points.length){
      const {points,polygon,cursor}=lassoSelection;
      ctx.save();ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);points.slice(1).forEach(point=>ctx.lineTo(point.x,point.y));
      if(polygon&&cursor)ctx.lineTo(cursor.x,cursor.y);
      if(points.length>2){ctx.closePath();ctx.fillStyle='rgba(22,119,210,.10)';ctx.fill()}
      ctx.setLineDash([5,4]);ctx.strokeStyle='#1677d2';ctx.lineWidth=1.5;ctx.stroke();ctx.restore()
    }
    if(nodeEditObjectId){
      const nodeObject=objects.find(object=>object.id===nodeEditObjectId);
      if(nodeObject&&polygonRings(nodeObject).length){
        ctx.save();polygonNodeRefs(nodeObject).forEach(({point},index)=>{
          ctx.beginPath();ctx.arc(point.x,point.y,index===nodeEditIndex?7:5,0,Math.PI*2);
          ctx.fillStyle=index===nodeEditIndex?'#efa36c':'#ffffff';ctx.fill();ctx.strokeStyle='#1677d2';ctx.lineWidth=2;ctx.stroke()
        });
        const selectedNode=polygonNodeRefs(nodeObject)[nodeEditIndex];
        if(selectedNode){
          const {point}=selectedNode;
          for(const key of ['inHandle','outHandle']){
            const handle=point[key];if(!handle)continue;
            const control={x:point.x+handle.x,y:point.y+handle.y};
            ctx.beginPath();ctx.moveTo(point.x,point.y);ctx.lineTo(control.x,control.y);ctx.strokeStyle='#62b8a5';ctx.lineWidth=1.5;ctx.stroke();
            ctx.beginPath();ctx.arc(control.x,control.y,5,0,Math.PI*2);ctx.fillStyle='#62b8a5';ctx.fill();ctx.strokeStyle='#ffffff';ctx.lineWidth=1.5;ctx.stroke()
          }
        }
        ctx.restore()
      }
    }
    if(syncControls){syncCornerRadiusControl();syncSelectionPropertyControls();syncSelectionFillControls();syncColors()}
  }
  let mediaPreviewObjectId=null,mediaPreviewSource=null,mediaPreviewType=null;
  $('audioPreview').onerror=()=>notify('Не удалось воспроизвести выбранное аудио: формат или кодек не поддерживается браузером');
  $('videoPreview').onerror=()=>notify('Не удалось воспроизвести выбранное видео: формат или кодек не поддерживается браузером');
  function clearTimelineMediaPlayers(){
    timelineMediaPlayers.forEach(player=>{player.pause();player.removeAttribute('src');player.load()});
    timelineMediaPlayers.clear();audioWaveforms.clear();audioWaveformJobs.clear()
  }
  function ensureAudioWaveform(object,player){
    if(object.type!=='audio'||typeof object.src!=='string')return;
    const source=object.src,cached=audioWaveforms.get(object.id),existingJob=audioWaveformJobs.get(object.id);
    if(cached?.source===source||existingJob?.source===source)return;
    const update=(state,peaks=null)=>{
      if(!objects.includes(object)||object.src!==source)return;
      audioWaveforms.set(object.id,{source,state,peaks});
      clearRenderCaches();
      if(isMediaOnFrame(object,currentFrame))render(false)
    };
    const AudioContextConstructor=window.AudioContext||window.webkitAudioContext;
    if(typeof AudioContextConstructor!=='function'){
      update('unsupported');return
    }
    if(!source.startsWith('data:audio/')||source.length>MAX_WAVEFORM_SOURCE_CHARS||!Number.isFinite(player.duration)||player.duration>MAX_WAVEFORM_DURATION_SECONDS){
      update('limit');return
    }
    audioWaveforms.set(object.id,{source,state:'loading'});
    clearRenderCaches();
    if(isMediaOnFrame(object,currentFrame))render(false);
    const job=Promise.resolve().then(async()=>{
      let context=null;
      try{
        context=new AudioContextConstructor();
        const separator=source.indexOf(','),header=separator>=0?source.slice(0,separator):'';
        if(!/^data:audio\/[^,]*;base64$/i.test(header))throw new Error('Audio source is not a base64 data URL');
        const base64=source.slice(separator+1),binary=atob(base64);
        if(binary.length>MAX_WAVEFORM_DECODE_BYTES){update('limit');return}
        const encoded=new Uint8Array(binary.length);
        for(let index=0;index<binary.length;index++)encoded[index]=binary.charCodeAt(index);
        const decoded=await context.decodeAudioData(encoded.buffer);
        if(decoded.duration>MAX_WAVEFORM_DURATION_SECONDS){update('limit');return}
        const channels=Array.from({length:decoded.numberOfChannels},(_,index)=>decoded.getChannelData(index));
        update('ready',FloxMediaWaveform.peaksFromChannels(channels,128))
      }catch(error){
        update('error');console.warn(`Could not create audio waveform for ${object.name||object.id}`,error)
      }finally{
        if(context&&context.state!=='closed'){
          try{await context.close()}catch(error){console.warn('Could not close the temporary waveform AudioContext',error)}
        }
        if(audioWaveformJobs.get(object.id)?.promise===job)audioWaveformJobs.delete(object.id)
      }
    });
    audioWaveformJobs.set(object.id,{source,promise:job})
  }
  function ensureTimelineMediaPlayer(object){
    let player=timelineMediaPlayers.get(object.id);
    if(player&&player.floxSource===object.src)return player;
    if(player){player.pause();player.removeAttribute('src');player.load()}
    player=document.createElement(object.type==='audio'?'audio':'video');
    player.preload='auto';player.playsInline=true;player.floxSource=object.src;
    player.onloadedmetadata=()=>{
      if(!objects.includes(object)||!Number.isFinite(player.duration)||player.duration<=0)return;
      const maximum=Math.max(1,5000-object.frame+1),durationFrames=Math.max(1,Math.min(maximum,Math.ceil(player.duration*(Number(settings.timeline_fps)||12))));
      if(object.durationFrames!==durationFrames){
        snapshot();object.durationFrames=durationFrames;frameCount=Math.max(frameCount,object.frame+durationFrames-1);
        syncTimelineControls();finishChange()
      }
      if(object.type==='audio')ensureAudioWaveform(object,player)
    };
    player.onloadeddata=()=>{if(object.type==='video')render(false)};
    player.onseeked=()=>{if(object.type==='video'&&!playing&&isMediaOnFrame(object,currentFrame))render(false)};
    player.onerror=()=>{
      if(!objects.includes(object))return;
      console.error(`Timeline ${object.type} could not be decoded`,player.error);
      if(!player.floxErrorReported){player.floxErrorReported=true;notify(`Не удалось декодировать ${object.type==='audio'?'аудио':'видео'}клип «${object.name||''}»`)}
    };
    timelineMediaPlayers.set(object.id,player);
    player.src=object.src;player.load();
    return player
  }
  function syncTimelineMedia(frame=currentFrame,shouldPlay=playing){
    const fps=Math.max(1,Number(settings.timeline_fps)||12),speed=Math.max(.1,Number(settings.playback_speed)||1);
    for(const object of objects.filter(isTimelineMedia)){
      const active=isMediaOnFrame(object,frame),existing=timelineMediaPlayers.get(object.id);
      if(!shouldPlay&&!active){
        if(existing?.paused===false)existing.pause();
        continue
      }
      const player=existing||ensureTimelineMediaPlayer(object);
      const desired=Math.max(0,(frame-object.frame)/fps);
      player.playbackRate=speed;
      player.volume=FloxMediaAudio.effectiveVolumeAtFrame(object,frame)/100;
      player.muted=!active;
      if(shouldPlay){
        if(player.readyState>=1){
          const target=active?desired:0,drift=Math.abs(player.currentTime-target);
          if(drift>Math.max(.18,2/fps))player.currentTime=target
        }
        if(player.paused&&!player.floxPlayRejected){
          const attempt=player.play();
          if(attempt&&typeof attempt.catch==='function')attempt.catch(error=>{
            player.floxPlayRejected=true;
            console.warn(`Timeline ${object.type} playback was blocked`,error);
            notify('Браузер заблокировал воспроизведение медиа. Нажмите ▶ ещё раз.')
          })
        }
      }else{
        player.pause();
        if(active&&player.readyState>=1&&Math.abs(player.currentTime-desired)>.04)player.currentTime=desired
      }
    }
  }
  function syncMediaPreview(selection){
    const item=selection.length===1&&['audio','video'].includes(selection[0].type)?selection[0]:null;
    const audio=$('audioPreview'),video=$('videoPreview'),section=$('mediaPreviewSection');
    if(!item||typeof item.src!=='string'||item.src.length>50000000||!item.src.startsWith(`data:${item.type}/`)){
      section.classList.add('hidden');
      if(mediaPreviewObjectId){
        audio.pause();video.pause();audio.removeAttribute('src');video.removeAttribute('src');audio.load();video.load();
        mediaPreviewObjectId=null;mediaPreviewSource=null;mediaPreviewType=null
      }
      return
    }
    section.classList.remove('hidden');
    const player=item.type==='audio'?audio:video;
    audio.classList.toggle('hidden',item.type!=='audio');video.classList.toggle('hidden',item.type!=='video');
    if(mediaPreviewObjectId!==item.id||mediaPreviewSource!==item.src||mediaPreviewType!==item.type){
      audio.pause();video.pause();audio.removeAttribute('src');video.removeAttribute('src');
      player.src=item.src;player.load();
      mediaPreviewObjectId=item.id;mediaPreviewSource=item.src;mediaPreviewType=item.type
    }
  }
  function syncMediaClipControls(selection){
    const media=selection.length===1&&isTimelineMedia(selection[0])?selection[0]:null;
    const editableMedia=media&&!media.locked&&!layers.find(layer=>layer.id===media.layer)?.locked?media:null;
    const start=$('mediaClipStart'),duration=$('mediaClipDuration'),volume=$('mediaClipVolume'),fadeIn=$('mediaClipFadeIn'),fadeOut=$('mediaClipFadeOut');
    const addKey=$('addAudioVolumeKeyframe'),removeKey=$('removeAudioVolumeKeyframe'),automationState=$('mediaVolumeAutomationState');
    [start,duration,volume,fadeIn,fadeOut].forEach(control=>{control.disabled=!editableMedia});
    if(!media)return;
    if(document.activeElement!==start)start.value=String(media.frame);
    if(document.activeElement!==duration)duration.value=String(Math.max(1,Number(media.durationFrames)||1));
    if(document.activeElement!==fadeIn)fadeIn.value=String(media.audioFadeInFrames??0);
    if(document.activeElement!==fadeOut)fadeOut.value=String(media.audioFadeOutFrames??0);
    const inClip=isMediaOnFrame(media,currentFrame),volumeKeyframes=media.audioVolumeKeyframes||[];
    if(document.activeElement!==volume)volume.value=String(Math.round(inClip?FloxMediaAudio.volumeAtFrame(media,currentFrame):Number(media.audioVolume??100)));
    const keyAtFrame=volumeKeyframes.some(keyframe=>keyframe.frame===currentFrame);
    addKey.disabled=!editableMedia||!inClip;
    removeKey.disabled=!editableMedia||!inClip||!keyAtFrame;
    addKey.textContent=keyAtFrame?'Обновить ключ громкости':'Добавить ключ громкости';
    automationState.textContent=`Автоматизация: ${volumeKeyframes.length} ключ(ей) · fade ${media.audioFadeInFrames??0}/${media.audioFadeOutFrames??0} кадров${inClip?` · кадр ${currentFrame}`:''}`
  }
  function syncImageRetouchControls(selection){
    const panel=$('imageRetouchControls'),images=selection.filter(object=>object.type==='image'&&typeof object.src==='string'&&object.src.startsWith('data:image/'));
    panel.classList.toggle('hidden',images.length===0);
    $('resetImageClone').disabled=!images.some(object=>Array.isArray(object.cloneStrokes)&&object.cloneStrokes.length);
    const luts=images.map(object=>object.imageLut),firstLut=luts[0];
    $('resetImageLut').disabled=!luts.some(Boolean);
    const lutDimensions=firstLut?[firstLut.size1D?`${firstLut.size1D}¹`:null,firstLut.size?`${firstLut.size}³`:null].filter(Boolean).join(' + '):'';
    $('imageLutStatus').textContent=!firstLut?'LUT не загружен'
      :luts.every(lut=>lut===firstLut)?`LUT: ${firstLut.title||'без названия'} · ${lutDimensions}`
      :'У выбранных изображений разные LUT';
    panel.querySelectorAll('[data-image-adjustment]').forEach(control=>{
      if(document.activeElement===control)return;
      const values=images.map(object=>window.FloxImageAdjustments.valueOf(object.imageAdjustments||{},control.dataset.imageAdjustment));
      control.value=values.length&&values.every(value=>value===values[0])?String(values[0]):String(window.FloxImageAdjustments.defaults[control.dataset.imageAdjustment])
    })
  }
  function syncModel3dControls(selection){
    const models=selection.filter(object=>object.type==='model3d'),panel=$('model3dControls');
    panel.classList.toggle('hidden',models.length===0);
    if(!models.length)return;
    const geometryValues=models.map(object=>['cube','sphere','pyramid','cylinder','custom'].includes(object.geometry)?object.geometry:'cube');
    if(document.activeElement!==$('model3dGeometry'))$('model3dGeometry').value=geometryValues.every(value=>value===geometryValues[0])?geometryValues[0]:'cube';
    $('exportModel3d').disabled=models.length!==1;
    panel.querySelectorAll('[data-model3d-rotation]').forEach(control=>{
      if(document.activeElement===control)return;
      const values=models.map(object=>Number(object[control.dataset.model3dRotation]??({rotationX:24,rotationY:38,rotationZ:0}[control.dataset.model3dRotation])));
      control.value=String(values.every(value=>value===values[0])?values[0]:0)
    });
    const depth=panel.querySelector('[data-model3d-depth]');
    if(document.activeElement!==depth){
      const values=models.map(object=>Number(object.depth??1));
      depth.value=String(values.every(value=>value===values[0])?values[0]:1)
    }
  }
  function syncSelectionPropertyControls(){
    const selection=currentSelection(),editable=editableSelection(selectionContents(selection));
    syncMediaPreview(selectionContents(selection));
    syncMediaClipControls(selectionContents(selection));
    syncImageRetouchControls(editable);
    syncModel3dControls(editable);
    const strokeWidth=$('strokeWidth'),strokeWidthContext=$('strokeWidthContext'),opacity=$('objectOpacity'),strokeOpacity=$('strokeOpacity'),fillOpacity=$('fillOpacity'),strokeStyle=$('strokeStyle');
    const contextControl=$('strokeWidthContextControl'),widths=editable.map(object=>Number(object.width)||0);
    const widthValue=widths.length&&widths.every(value=>value===widths[0])?String(widths[0]):widths.length?'':'4';
    if(document.activeElement!==strokeWidth){
      strokeWidth.value=widthValue
    }
    if(document.activeElement!==strokeWidthContext)strokeWidthContext.value=widthValue;
    contextControl.classList.toggle('hidden',editable.length===0);
    if(document.activeElement!==opacity){
      const opacityValues=editableSelection(selection).map(object=>Number(object.opacity??100));
      opacity.value=opacityValues.length&&opacityValues.every(value=>value===opacityValues[0])?String(opacityValues[0]):'100';
      $('objectOpacityValue').textContent=`${opacity.value}%`
    }
    if(document.activeElement!==strokeOpacity){
      const strokeOpacityValues=editable.map(object=>Number(object.strokeOpacity??100));
      strokeOpacity.value=strokeOpacityValues.length&&strokeOpacityValues.every(value=>value===strokeOpacityValues[0])?String(strokeOpacityValues[0]):String(settings.stroke_opacity??100);
      if(!editable.length)strokeOpacity.value=String(settings.stroke_opacity??100);
      $('strokeOpacityValue').textContent=`${strokeOpacity.value}%`
    }
    if(document.activeElement!==fillOpacity){
      const fillOpacityValues=editable.map(object=>Number(object.fillOpacity??100));
      fillOpacity.value=fillOpacityValues.length&&fillOpacityValues.every(value=>value===fillOpacityValues[0])?String(fillOpacityValues[0]):String(settings.fill_opacity??100);
      if(!editable.length)fillOpacity.value=String(settings.fill_opacity??100);
      $('fillOpacityValue').textContent=`${fillOpacity.value}%`
    }
    if(document.activeElement!==strokeStyle){
      const dashes=editable.map(object=>object.dash||'solid');
      strokeStyle.value=dashes.length&&dashes.every(value=>value===dashes[0])&&['solid','dashed','dotted'].includes(dashes[0])?dashes[0]:'solid'
    }
    const named=editable[0];
    if(document.activeElement!==$('objectName')){
      const names=editable.map(object=>String(object.name||''));
      $('objectName').value=names.length&&names.every(name=>name===names[0])?names[0]:''
    }
    if(document.activeElement!==$('objectTags')){
      const tags=editable.map(object=>(Array.isArray(object.tags)?object.tags:[]).join(', '));
      $('objectTags').value=tags.length&&tags.every(value=>value===tags[0])?tags[0]:''
    }
  }
  function syncCornerRadiusControl(){
    const control=$('cornerRadius');
    const shape=selectionContents(currentSelection()).find(object=>['rect','roundrect'].includes(object.type)&&!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked);
    control.disabled=!shape;
    control.value=shape?Math.max(0,Number(shape.cornerRadius??(shape.type==='roundrect'?18:0))):18
  }
  function applyZoom(){ $('canvasWrap').style.transform=`translate(${panOffset.x}px,${panOffset.y}px) scale(${zoom})`; $('zoomValue').textContent=`${Math.round(zoom*100)}%`;$('zoomIn').title=`Увеличить масштаб (до 800%)`;$('zoomOut').title='Уменьшить масштаб (минимум 10%)' }
  function renameLayer(layer,row){
    const nameNode=[...row.querySelectorAll('span')].find(node=>!node.classList.contains('layer-eye'));
    if(!nameNode)return;
    const input=document.createElement('input');input.className='layer-rename-input';input.type='text';input.maxLength=160;input.value=layer.name;input.setAttribute('aria-label','Новое имя слоя');
    let finished=false;
    const finish=commit=>{
      if(finished)return;finished=true;
      const name=input.value.trim();
      if(commit&&name&&name!==layer.name){snapshot();layer.name=name;save()}
      else if(commit&&!name)notify('Имя слоя не может быть пустым');
      renderLayers();renderTimeline();render()
    };
    input.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Enter'){event.preventDefault();finish(true)}else if(event.key==='Escape'){event.preventDefault();finish(false)}});
    input.addEventListener('click',event=>event.stopPropagation());input.addEventListener('blur',()=>finish(true));
    nameNode.replaceWith(input);input.focus();input.select()
  }
  function reorderLayer(sourceId,targetId,after){
    if(!sourceId||sourceId===targetId)return;
    const source=layers.find(layer=>layer.id===sourceId),target=layers.find(layer=>layer.id===targetId);
    if(!source||!target)return;
    const next=layers.filter(layer=>layer.id!==sourceId),targetIndex=next.findIndex(layer=>layer.id===targetId);
    next.splice(targetIndex+(after?1:0),0,source);
    if(next.every((layer,index)=>layer.id===layers[index].id))return;
    snapshot();layers=next;renderLayers();renderTimeline();render();save()
  }
  function bindLayerRow(element,layer){
    element.draggable=true;element.title='Перетащите ряд, чтобы изменить порядок. Нажмите ✎ или щёлкните правой кнопкой, чтобы переименовать.';
    element.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();renameLayer(layer,element)});
    element.addEventListener('dragstart',event=>{draggedLayerId=layer.id;element.classList.add('dragging');event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',layer.id)});
    element.addEventListener('dragover',event=>{event.preventDefault();event.dataTransfer.dropEffect='move';const after=event.clientY>element.getBoundingClientRect().top+element.clientHeight/2;element.classList.toggle('drop-after',after);element.classList.toggle('drop-before',!after)});
    element.addEventListener('dragleave',()=>element.classList.remove('drop-before','drop-after'));
    element.addEventListener('drop',event=>{event.preventDefault();const sourceId=draggedLayerId||event.dataTransfer.getData('text/plain'),after=event.clientY>element.getBoundingClientRect().top+element.clientHeight/2;reorderLayer(sourceId,layer.id,after);draggedLayerId=null});
    element.addEventListener('dragend',()=>{draggedLayerId=null;element.classList.remove('dragging','drop-before','drop-after')})
  }
  function renderLayers(){
    const list=$('layerList'),names=$('timelineLayerNames');list.replaceChildren();names.replaceChildren();
    layerOpacityById=new Map(layers.map(layer=>[layer.id,layer.opacity??100]));
    layers.forEach(l=>{
      const el=document.createElement('div');el.className='layer-item'+(l.id===activeLayer?' selected':'');bindLayerRow(el,l);
      const icon=document.createElement('button');icon.type='button';icon.className='layer-icon layer-lock';icon.textContent=l.locked?'▣':'▱';icon.title=l.locked?'Разблокировать слой':'Заблокировать слой';icon.onclick=e=>{e.stopPropagation();l.locked=!l.locked;renderLayers();save()};
      const title=document.createElement('span');title.textContent=l.name;
      const visibility=document.createElement('button');visibility.type='button';visibility.className='layer-actions';visibility.textContent=l.visible?'◉':'⊘';visibility.setAttribute('aria-label',`${l.visible?'Скрыть':'Показать'} слой ${l.name}`);
      visibility.onclick=e=>{e.stopPropagation();l.visible=!l.visible;clearRenderCaches();renderLayers();render()};
      const rename=document.createElement('button');rename.type='button';rename.className='layer-rename-button';rename.textContent='✎';rename.title=`Переименовать слой «${l.name}»`;rename.setAttribute('aria-label',`Переименовать слой ${l.name}`);rename.onclick=e=>{e.stopPropagation();renameLayer(l,el)};
      el.append(icon,title,visibility,rename);el.onclick=()=>{activeLayer=l.id;renderLayers()};list.appendChild(el);
      const row=document.createElement('div');row.className='timeline-layer-name'+(l.id===activeLayer?' selected':'');bindLayerRow(row,l);
      const eye=document.createElement('span');eye.className='layer-eye';eye.textContent=l.visible?'◉':'⊘';const name=document.createElement('span');name.textContent=l.name;
      const edit=document.createElement('button');edit.type='button';edit.className='layer-rename-button';edit.textContent='✎';edit.title=`Переименовать слой «${l.name}»`;edit.setAttribute('aria-label',`Переименовать слой ${l.name}`);edit.onclick=e=>{e.stopPropagation();renameLayer(l,row)};
      row.append(eye,name,edit);row.onclick=()=>{activeLayer=l.id;renderLayers()};names.appendChild(row)
    });
    const active=layers.find(layer=>layer.id===activeLayer);
    $('layerOpacity').value=active?.opacity??100;
    $('layerOpacityValue').textContent=`${$('layerOpacity').value}%`;
    $('layerOpacity').disabled=!active;
    renderAssetLibrary();
  }
  function renderTimeline(){
    const ruler=$('frameRuler'), rows=$('frameRows');ruler.replaceChildren();rows.replaceChildren();
    const keyframes=new Map(),tweenFrames=new Map(),tracks=new Map(),mediaEvents=new Map();
    for(const object of objects){
      if(!keyframes.has(object.layer))keyframes.set(object.layer,new Set());
      keyframes.get(object.layer).add(object.frame);
      if(isTimelineMedia(object)){
        if(!mediaEvents.has(object.layer))mediaEvents.set(object.layer,new Map());
        const events=mediaEvents.get(object.layer),startFrame=object.frame,endFrame=Math.min(frameCount+1,object.frame+Math.max(1,Number(object.durationFrames)||1));
        if(!events.has(startFrame))events.set(startFrame,{starts:[],ends:[]});
        if(!events.has(endFrame))events.set(endFrame,{starts:[],ends:[]});
        events.get(startFrame).starts.push(object);events.get(endFrame).ends.push(object)
      }
      if(object.trackId){
        const key=`${object.layer}:${object.trackId}`;
        if(!tracks.has(key))tracks.set(key,[]);
        tracks.get(key).push(object.frame);
      }
    }
    for(const [layerId,frames] of Object.entries(settings.blank_keyframes||{})){
      if(!keyframes.has(layerId))keyframes.set(layerId,new Set());
      frames.forEach(frame=>keyframes.get(layerId).add(frame));
    }
    for(const [key,frames] of tracks){
      const layerId=key.slice(0,key.indexOf(':')),ordered=[...new Set(frames)].sort((a,b)=>a-b);
      if(!tweenFrames.has(layerId))tweenFrames.set(layerId,new Set());
      for(let index=0;index<ordered.length-1;index++)for(let frame=ordered[index]+1;frame<ordered[index+1];frame++){
        if(settings.blank_keyframes?.[layerId]?.some(blankFrame=>blankFrame>ordered[index]&&blankFrame<=frame))break;
        tweenFrames.get(layerId).add(frame)
      }
    }
    for(let i=1;i<=frameCount;i++){
      const n=document.createElement('div');n.className='frame-number'+(settings.frame_markers?.[i]?' marked':'');n.textContent=i;
      if(settings.frame_markers?.[i])n.title=settings.frame_markers[i];
      ruler.appendChild(n)
    }
    layers.forEach(l=>{
      const row=document.createElement('div');row.className='frame-row';const events=mediaEvents.get(l.id)||new Map(),activeMedia=new Map();
      for(let i=1;i<=frameCount;i++){
        const event=events.get(i);
        if(event){event.ends.forEach(object=>activeMedia.delete(object.id));event.starts.forEach(object=>activeMedia.set(object.id,object))}
        const isBlank=settings.blank_keyframes?.[l.id]?.includes(i),isKey=keyframes.get(l.id)?.has(i),isTween=tweenFrames.get(l.id)?.has(i);
        const cell=document.createElement('div');
        const mediaClip=activeMedia.values().next().value;
        cell.className='frame-cell'+(i===currentFrame?' current':'')+(isKey?' keyframe':'')+(isBlank?' blank-keyframe':'')+(!isKey&&isTween?' tween':'')+(mediaClip?' media-clip':'')+(mediaClip?.type==='video'?' media-video':'')+(event?.starts.length?' media-start':'')+(events.get(i+1)?.ends.length?' media-end':'')+(settings.frame_markers?.[i]?' marked':'');
        if(mediaClip)cell.title=`${mediaClip.type==='audio'?'Аудио':'Видео'}: ${mediaClip.name||'клип'} · кадры ${mediaClip.frame}–${Math.min(frameCount,mediaClip.frame+Math.max(1,Number(mediaClip.durationFrames)||1)-1)}`;
        if(settings.frame_markers?.[i])cell.title=settings.frame_markers[i];
        cell.onclick=()=>{currentFrame=i;updateTimeline();render()};
        row.appendChild(cell)
      }
      rows.appendChild(row)
    });
    $('currentFrameLabel').textContent=currentFrame;$('frameCountLabel').textContent=frameCount;
    $('loopEnd').max=frameCount;$('loopStart').max=frameCount;
  }
  function updateTimeline(){renderTimeline();$('canvasHint').style.opacity=objects.length?'0':'1'}
  function syncColors(){
    const selected=selectionContents(currentSelection())[0];
    strokeColor.value=selected?.stroke&&/^#[0-9a-f]{6}$/i.test(selected.stroke)?selected.stroke:settings.stroke_color||'#f0a36b';
    fillColor.value=selected?.fill&&/^#[0-9a-f]{6}$/i.test(selected.fill)?selected.fill:settings.fill_color||'#f0a36b';
    $('shadowColor').value=selected?.shadowColor&&/^#[0-9a-f]{6}$/i.test(selected.shadowColor)?selected.shadowColor:settings.shadow_color||'#20202a';
    $('shadowEnabled').checked=selected?selected.shadowEnabled===true:settings.shadow_enabled===true;
    renderColorSwatches();updateContrast()
  }
  function renderColorSwatches(){
    const validSwatches=Array.isArray(settings.color_swatches)?settings.color_swatches.filter(color=>/^#[0-9a-f]{6}$/i.test(color)).slice(0,24):[];
    settings.color_swatches=validSwatches.length?validSwatches:['#f0a36b','#e05d8a','#20202a','#73c9a0','#579bea'];
    settings.color_history=Array.isArray(settings.color_history)?settings.color_history.filter(color=>/^#[0-9a-f]{6}$/i.test(color)).slice(0,16):[];
    const getTarget=()=>{
      const tab=document.querySelector('[data-color-tab].selected')?.dataset.colorTab||'fill';
      return tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor')
    };
    const build=(containerId,colors,recordHistory)=>{
      const container=$(containerId);container.replaceChildren();
      colors.forEach(color=>{
        const button=document.createElement('button');button.type='button';button.className='color-swatch';button.style.background=color;button.dataset.color=color;button.title=color;
        button.onclick=()=>{
          const target=getTarget();target.value=color;
          if(recordHistory){settings.color_history=[color,...settings.color_history.filter(item=>item!==color)].slice(0,16);save();renderColorSwatches()}
          target.dispatchEvent(new Event('input',{bubbles:true}));
          target.dispatchEvent(new Event('change',{bubbles:true}))
        };
        container.appendChild(button)
      })
    };
    build('colorSwatches',settings.color_swatches,false);build('colorHistory',settings.color_history,true)
  }
  $('addSwatch').onclick=()=>{
    const tab=document.querySelector('[data-color-tab].selected')?.dataset.colorTab||'fill';
    const color=(tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor')).value;
    settings.color_swatches=[color,...settings.color_swatches.filter(item=>item!==color)].slice(0,24);
    save();renderColorSwatches()
  };
  function hexToRgb(hex){
    const value=parseInt(String(hex).replace('#',''),16);
    return [(value>>16)&255,(value>>8)&255,value&255]
  }
  function rgbToHex(rgb){
    return '#'+rgb.map(value=>Math.max(0,Math.min(255,Math.round(value))).toString(16).padStart(2,'0')).join('')
  }
  function rgbToHsl(rgb){
    const r=rgb[0]/255,g=rgb[1]/255,b=rgb[2]/255;
    const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
    let h=0,s=0,l=(max+min)/2;
    if(delta){s=l>.5?delta/(2-max-min):delta/(max+min);if(max===r)h=((g-b)/delta+(g<b?6:0))*60;else if(max===g)h=((b-r)/delta+2)*60;else h=((r-g)/delta+4)*60}
    return [h,s*100,l*100]
  }
  function hslToRgb(hsl){
    const h=((hsl[0]%360)+360)%360,s=hsl[1]/100,l=hsl[2]/100;
    const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;
    let r=0,g=0,b=0;
    if(h<60)[r,g,b]=[c,x,0];else if(h<120)[r,g,b]=[x,c,0];else if(h<180)[r,g,b]=[0,c,x];else if(h<240)[r,g,b]=[0,x,c];else if(h<300)[r,g,b]=[x,0,c];else[r,g,b]=[c,0,x];
    return [(r+m)*255,(g+m)*255,(b+m)*255]
  }
  function hslToHex(hsl){return rgbToHex(hslToRgb(hsl))}
  function relativeLuminance(hex){
    const channels=hexToRgb(hex).map(value=>{const c=value/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4});
    return .2126*channels[0]+.7152*channels[1]+.0722*channels[2]
  }
  function contrastRatio(a,b){
    const left=relativeLuminance(a),right=relativeLuminance(b);
    return (Math.max(left,right)+.05)/(Math.min(left,right)+.05)
  }
  function generatedHarmony(base,type){
    const hsl=rgbToHsl(hexToRgb(base)),h=hsl[0],s=hsl[1],l=hsl[2];
    const offsets=type==='complementary'?[0,180,-30,30,210]:type==='triadic'?[0,120,240,-60,60]:type==='split'?[0,150,210,-25,25]:[0,-30,-15,15,30];
    return offsets.map((offset,index)=>hslToHex([h+offset,Math.max(35,Math.min(95,s+(index%2?8:-4))),Math.max(18,Math.min(82,l+(index-2)*3))]))
  }
  function updateContrast(){
    const tab=document.querySelector('[data-color-tab].selected')?.dataset.colorTab||'fill';
    const foreground=(tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor')).value||'#20202a';
    const background=settings.background_color||'#fbfaf7';
    const ratio=contrastRatio(foreground,background);
    $('contrastRatio').textContent=`${ratio.toFixed(2)}:1 ${ratio>=7?'AAA':ratio>=4.5?'AA':'Низкий'}`;
    $('contrastPreview').style.background=foreground;$('contrastPreview').style.color=contrastRatio(foreground,'#20202a')>=contrastRatio(foreground,'#ffffff')?'#20202a':'#ffffff'
  }
  $('generatePalette').onclick=()=>{
    const tab=document.querySelector('[data-color-tab].selected')?.dataset.colorTab||'fill';
    const base=(tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor')).value;
    const colors=generatedHarmony(base,$('paletteHarmony').value);
    const container=$('generatedPalette');container.replaceChildren();
    colors.forEach(color=>{
      const button=document.createElement('button');button.type='button';button.className='color-swatch';button.style.background=color;button.dataset.color=color;button.title=color;
      button.onclick=()=>{
        const target=tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor');
        target.value=color;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));
        settings.color_history=[color,...settings.color_history.filter(item=>item!==color)].slice(0,16);save();renderColorSwatches();updateContrast()
      };
      container.appendChild(button)
    });
    updateContrast()
  };
  function selectColorTab(tab){
    document.querySelectorAll('[data-color-tab]').forEach(button=>button.classList.toggle('selected',button.dataset.colorTab===tab));
    document.querySelectorAll('[data-color-view]').forEach(view=>view.classList.toggle('hidden',view.dataset.colorView!==tab))
  }
  $('colorPickerButton').onclick=()=>{
    const open=$('colorPopover').classList.contains('hidden');
    $('colorPopover').classList.toggle('hidden',!open);$('colorPickerButton').setAttribute('aria-expanded',String(open));
    if(open)selectColorTab('stroke')
  };
  document.querySelectorAll('[data-color-tab]').forEach(button=>button.onclick=()=>{selectColorTab(button.dataset.colorTab);renderColorSwatches();updateContrast()});
  document.addEventListener('pointerdown',event=>{
    if(!$('colorPickerButton').contains(event.target)&&!$('colorPopover').contains(event.target)){
      $('colorPopover').classList.add('hidden');$('colorPickerButton').setAttribute('aria-expanded','false')
    }
  });
  document.querySelectorAll('.tool[data-tool]').forEach(b=>b.addEventListener('click',()=>setTool(b.dataset.tool)));
  const toolUsesShapeStrokeWidth=t=>['line','rect','roundrect','ellipse','triangle','polygon','star'].includes(t);
  function syncToolWidthControl(){
    const shapeWidth=toolUsesShapeStrokeWidth(tool),control=$('brushSize');
    $('toolWidthLabel').textContent=shapeWidth?'Толщина':'Размер';
    control.min=shapeWidth?'0':'1';
    control.value=shapeWidth?settings.shape_stroke_width:settings.brush_size
  }
  function setTool(t){
    if(lassoSelection?.polygon&&t!=='polygonLasso'){lassoSelection=null;render()}
    if(smartSplitStroke&&t!=='smartSplit'){smartSplitStroke=null;render()}
    if(tool==='cloneStamp'&&t!=='cloneStamp'){cloneStampSource=null;cloneStampStroke=null;render()}
    tool=t;document.querySelectorAll('.tool[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));$('activeToolLabel').textContent=labels[t]||t;$('toolBadge').textContent=t.toUpperCase();canvas.style.cursor=t==='select'?'default':t==='text'?'text':'crosshair';
    syncToolWidthControl();
    $('blurSettings').classList.toggle('hidden',t!=='blur');
    $('blurTypeSettings').classList.toggle('hidden',t!=='blur');
    $('magicToleranceControl').classList.toggle('hidden',t!=='magic');
    $('quickSelectSizeControl').classList.toggle('hidden',t!=='quick');
    $('smartSplitSizeControl').classList.toggle('hidden',t!=='smartSplit');
    if(['brush','pencil','rect','ellipse','line','text','polygon','star','triangle','roundrect'].includes(t))markLearningComplete('Выбрать инструмент');
    if(t==='blur')markLearningComplete('Размыть объект');
  }
  function hit(p,o){
    if(o.isEraser||o.type==='eraser')return false;
    if(o.type==='stroke')return (o.points||[]).some(q=>Math.hypot(q.x-p.x,q.y-p.y)<Math.max(10,o.width));
    if(o.type==='polygon'&&polygonRings(o).length){
      const bounds=objectBounds(o),cx=bounds.x+bounds.w/2,cy=bounds.y+bounds.h/2,rotation=-(o.rotation||0)*Math.PI/180,dx=p.x-cx,dy=p.y-cy,local={x:cx+dx*Math.cos(rotation)-dy*Math.sin(rotation),y:cy+dx*Math.sin(rotation)+dy*Math.cos(rotation)};
      const rings=polygonRings(o).map(ring=>FloxVectorGeometry.flattenRing(ring));
      if(o.fillEnabled!==false&&polygonContains(local,rings))return true;
      return rings.some(ring=>ring.some((point,index)=>quickSelectionPointToSegmentDistanceSq(local,point,ring[(index+1)%ring.length])<=Math.pow(Math.max(5,(o.width||0)/2+3),2)))
    }
    if(o.type==='text')return p.x>=o.x&&p.x<o.x+160&&p.y>=o.y&&p.y<o.y+(o.textSize||30)*1.3;
    return p.x>=Math.min(o.x,o.x2)-5&&p.x<=Math.max(o.x,o.x2)+5&&p.y>=Math.min(o.y,o.y2)-5&&p.y<=Math.max(o.y,o.y2)+5
  }
  function magicSelectionColor(object){
    const fill=typeof object.fill==='string'?object.fill:'';
    const textColor=typeof object.color==='string'?object.color:'';
    const stroke=typeof object.stroke==='string'?object.stroke:'';
    const makeColor=(key,value)=>{
      if(!value||value==='transparent')return null;
      const normalized=value.toLowerCase(),hex=normalized.match(/^#([0-9a-f]{6})$/);
      if(!hex)return {key,value:normalized};
      const packed=parseInt(hex[1],16);
      return {key,value:normalized,rgb:[packed>>16,(packed>>8)&255,packed&255]}
    };
    if(fill&&fill!=='transparent'&&object.fillEnabled!==false)return makeColor('fill',fill);
    if(object.type==='text'&&textColor)return makeColor('color',textColor);
    if(stroke&&object.strokeEnabled!==false)return makeColor('stroke',stroke);
    return null
  }
  function magicColorsMatch(first,second){
    if(!first||!second||first.key!==second.key)return false;
    if(first.value===second.value)return true;
    const tolerance=Math.max(0,Math.min(255,Number(settings.magic_tolerance)||0));
    if(tolerance===0||!first.rgb||!second.rgb)return false;
    return first.rgb.every((channel,index)=>Math.abs(channel-second.rgb[index])<=tolerance)
  }
  function magicSelectAt(point,event){
    const available=currentObjects().filter(isSelectableObject);
    const target=[...available].reverse().find(object=>hit(point,object));
    if(!target){notify('Щёлкните по разблокированной фигуре или штриху');return}
    const color=magicSelectionColor(target);
    const matches=color
      ?available.filter(object=>magicColorsMatch(color,magicSelectionColor(object)))
      :[target];
    setSelectionOperation(matches.map(object=>object.id),selectionOperationForEvent(event));
    materializeGeneratedSelection();
    render();
    notify(color?`Выделено объектов в диапазоне цвета: ${matches.length}`:'Выделен объект без обычной заливки или обводки')
  }
  function quickSelectionLineIntersectsBounds(start,end,bounds){
    const dx=end.x-start.x,dy=end.y-start.y;
    let entering=0,leaving=1;
    const clip=(p,q)=>{
      if(p===0)return q>=0;
      const ratio=q/p;
      if(p<0){if(ratio>leaving)return false;if(ratio>entering)entering=ratio}
      else{if(ratio<entering)return false;if(ratio<leaving)leaving=ratio}
      return true
    };
    return clip(-dx,start.x-bounds.x)&&clip(dx,bounds.x+bounds.w-start.x)&&clip(-dy,start.y-bounds.y)&&clip(dy,bounds.y+bounds.h-start.y)
  }
  function quickSelectionPointToBoundsDistanceSq(point,bounds){
    const dx=Math.max(bounds.x-point.x,0,point.x-(bounds.x+bounds.w));
    const dy=Math.max(bounds.y-point.y,0,point.y-(bounds.y+bounds.h));
    return dx*dx+dy*dy
  }
  function quickSelectionPointToSegmentDistanceSq(point,start,end){
    const dx=end.x-start.x,dy=end.y-start.y,lengthSq=dx*dx+dy*dy;
    const ratio=lengthSq?Math.max(0,Math.min(1,((point.x-start.x)*dx+(point.y-start.y)*dy)/lengthSq)):0;
    return (point.x-start.x-dx*ratio)**2+(point.y-start.y-dy*ratio)**2
  }
  function quickSelectionSegmentIntersectsBounds(start,end,bounds,radius){
    if(quickSelectionLineIntersectsBounds(start,end,bounds))return true;
    const radiusSq=radius*radius;
    if(Math.min(quickSelectionPointToBoundsDistanceSq(start,bounds),quickSelectionPointToBoundsDistanceSq(end,bounds))<=radiusSq)return true;
    const corners=[{x:bounds.x,y:bounds.y},{x:bounds.x+bounds.w,y:bounds.y},{x:bounds.x,y:bounds.y+bounds.h},{x:bounds.x+bounds.w,y:bounds.y+bounds.h}];
    return corners.some(corner=>quickSelectionPointToSegmentDistanceSq(corner,start,end)<=radiusSq)
  }
  function quickSelectionIntersectsObject(points,objectBoundsValue,size){
    const radius=size/2,bounds=objectBoundsValue,radiusSq=radius*radius;
    for(let index=0;index<points.length;index++){
      const point=points[index];
      if(quickSelectionPointToBoundsDistanceSq(point,bounds)<=radiusSq)return true;
      if(index>0&&quickSelectionSegmentIntersectsBounds(points[index-1],point,bounds,radius))return true
    }
    return false
  }
  function finishQuickSelection(){
    const gesture=quickSelection;
    if(!gesture)return;
    quickSelection=null;
    const size=Math.max(10,Math.min(200,Number(settings.quick_selection_size)||48));
    const matches=currentObjects().filter(object=>isSelectableObject(object)&&quickSelectionIntersectsObject(gesture.points,objectBounds(object),size)).map(object=>object.id);
    setSelectionOperation(matches,gesture.mode);
    materializeGeneratedSelection();
    render();
    notify(matches.length?`Быстро выделено объектов: ${matches.length}`:'В области кисти нет доступных объектов')
  }
  function splitObjectByBrush(object,points,size){
    const bounds=objectBounds(object),angle=(Number(object.rotation)||0)*Math.PI/180,cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
    const visualWidth=cos*bounds.w+sin*bounds.h,visualHeight=sin*bounds.w+cos*bounds.h;
    const effects=Array.isArray(object.blurEffects)?object.blurEffects:[];
    const effectPadding=effects.reduce((padding,effect)=>Math.max(padding,Math.max(1,Math.min(80,Number(effect.radius)||8))*3+Math.max(1,Math.min(80,Number(effect.size)||8))/2+24),0);
    const padding=Math.ceil(Math.max(size/2+24,effectPadding,object.shadowEnabled?28:0));
    const centerX=bounds.x+bounds.w/2,centerY=bounds.y+bounds.h/2;
    const left=Math.max(0,Math.floor(centerX-visualWidth/2-padding)),top=Math.max(0,Math.floor(centerY-visualHeight/2-padding));
    const right=Math.min(canvas.width,Math.ceil(centerX+visualWidth/2+padding)),bottom=Math.min(canvas.height,Math.ceil(centerY+visualHeight/2+padding));
    const width=right-left,height=bottom-top,pixelCount=width*height;
    if(width<2||height<2)return {ok:false,reason:'Объект не попадает в область холста'};
    if(pixelCount>8000000)return {ok:false,reason:'Объект слишком велик для разделения за один шаг'};
    const sourceCanvas=document.createElement('canvas');sourceCanvas.width=width;sourceCanvas.height=height;
    const sourceContext=sourceCanvas.getContext('2d',{willReadFrequently:true});
    sourceContext.translate(-left,-top);
    drawShape(sourceContext,{...object,opacity:100},false,'normal',1,'',1,'__smart_split__');
    const source=sourceContext.getImageData(0,0,width,height);
    const maskCanvas=document.createElement('canvas');maskCanvas.width=width;maskCanvas.height=height;
    const maskContext=maskCanvas.getContext('2d',{willReadFrequently:true});
    maskContext.translate(-left,-top);maskContext.beginPath();maskContext.moveTo(points[0].x,points[0].y);
    points.slice(1).forEach(point=>maskContext.lineTo(point.x,point.y));
    if(points.length===1)maskContext.lineTo(points[0].x+.01,points[0].y+.01);
    maskContext.strokeStyle='#fff';maskContext.lineWidth=size;maskContext.lineCap='round';maskContext.lineJoin='round';maskContext.stroke();
    const mask=maskContext.getImageData(0,0,width,height),labels=new Uint16Array(pixelCount),queue=new Uint32Array(pixelCount);
    let components=0;
    const fragments=[];
    for(let startIndex=0;startIndex<pixelCount;startIndex++){
      if(labels[startIndex]||source.data[startIndex*4+3]<=8||mask.data[startIndex*4+3]>=128)continue;
      components++;
      if(components>256){sourceCanvas.width=0;maskCanvas.width=0;return {ok:false,reason:'Слишком много отдельных частей за один раз. Разделите объект несколькими штрихами.'};}
      let head=0,tail=0,minX=width,minY=height,maxX=-1,maxY=-1;queue[tail++]=startIndex;labels[startIndex]=components;
      while(head<tail){
        const index=queue[head++],x=index%width,y=Math.floor(index/width);
        minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          if(!dx&&!dy)continue;
          const nx=x+dx,ny=y+dy;
          if(nx<0||nx>=width||ny<0||ny>=height)continue;
          const neighbor=ny*width+nx;
          if(!labels[neighbor]&&source.data[neighbor*4+3]>8&&mask.data[neighbor*4+3]<128){
            labels[neighbor]=components;queue[tail++]=neighbor
          }
        }
      }
      const partWidth=maxX-minX+1,partHeight=maxY-minY+1,partCanvas=document.createElement('canvas');
      partCanvas.width=partWidth;partCanvas.height=partHeight;
      const partContext=partCanvas.getContext('2d'),partImage=partContext.createImageData(partWidth,partHeight);
      for(let pixel=0;pixel<tail;pixel++){
        const index=queue[pixel],sourceOffset=index*4,alpha=source.data[sourceOffset+3],cutAlpha=mask.data[sourceOffset+3];
        const sideAlpha=alpha-Math.round(alpha*cutAlpha/255);
        if(sideAlpha<=0)continue;
        const x=index%width-minX,y=Math.floor(index/width)-minY,offset=(y*partWidth+x)*4;
        partImage.data[offset]=source.data[sourceOffset];partImage.data[offset+1]=source.data[sourceOffset+1];
        partImage.data[offset+2]=source.data[sourceOffset+2];partImage.data[offset+3]=sideAlpha
      }
      partContext.putImageData(partImage,0,0);
      fragments.push({id:crypto.randomUUID(),type:'image',src:partCanvas.toDataURL('image/png'),x:left+minX,y:top+minY,x2:left+maxX+1,y2:top+maxY+1,opacity:object.opacity??100,strokeEnabled:false,width:0,shadowEnabled:false,layer:object.layer,frame:object.frame});
      partCanvas.width=0
    }
    if(!components){sourceCanvas.width=0;maskCanvas.width=0;return {ok:false,reason:'Разрез не оставил частей объекта'};}
    let cutLeft=width,cutTop=height,cutRight=-1,cutBottom=-1;
    for(let index=0;index<pixelCount;index++){
      if(source.data[index*4+3]<=0||mask.data[index*4+3]===0)continue;
      const x=index%width,y=Math.floor(index/width);
      cutLeft=Math.min(cutLeft,x);cutTop=Math.min(cutTop,y);cutRight=Math.max(cutRight,x);cutBottom=Math.max(cutBottom,y)
    }
    if(cutRight<cutLeft||cutBottom<cutTop){sourceCanvas.width=0;maskCanvas.width=0;return {ok:false,reason:'Разрез не создал отдельную вырезанную часть'};}
    const cutWidth=cutRight-cutLeft+1,cutHeight=cutBottom-cutTop+1,cutCanvas=document.createElement('canvas');
    cutCanvas.width=cutWidth;cutCanvas.height=cutHeight;
    const cutContext=cutCanvas.getContext('2d'),cutImage=cutContext.createImageData(cutWidth,cutHeight);
    for(let y=0;y<cutHeight;y++)for(let x=0;x<cutWidth;x++){
      const index=(cutTop+y)*width+cutLeft+x,sourceOffset=index*4,alpha=source.data[sourceOffset+3],selectedAlpha=Math.round(alpha*mask.data[sourceOffset+3]/255);
      if(selectedAlpha<=0)continue;
      const offset=(y*cutWidth+x)*4;
      cutImage.data[offset]=source.data[sourceOffset];cutImage.data[offset+1]=source.data[sourceOffset+1];
      cutImage.data[offset+2]=source.data[sourceOffset+2];cutImage.data[offset+3]=selectedAlpha
    }
    cutContext.putImageData(cutImage,0,0);
    const cutFragment={id:crypto.randomUUID(),type:'image',src:cutCanvas.toDataURL('image/png'),x:left+cutLeft,y:top+cutTop,x2:left+cutRight+1,y2:top+cutBottom+1,opacity:object.opacity??100,strokeEnabled:false,width:0,shadowEnabled:false,layer:object.layer,frame:object.frame};
    fragments.push(cutFragment);cutCanvas.width=0;
    sourceCanvas.width=0;maskCanvas.width=0;
    return {ok:true,fragments,cutFragmentId:cutFragment.id,remainingCount:components}
  }
  function finishSmartSplit(){
    const gesture=smartSplitStroke;
    if(!gesture)return;
    smartSplitStroke=null;
    if(gesture.points.length<2){render();notify('Проведите кистью через объект от края до края');return}
    const size=Math.max(4,Math.min(100,Number(settings.smart_split_size)||24));
    const target=[...currentObjects()].reverse().find(object=>isSelectableObject(object)&&!object.generatedTween&&quickSelectionIntersectsObject(gesture.points,objectBounds(object),size));
    if(!target){render();notify('Проведите по видимому разблокированному объекту');return}
    let result;
    try{result=splitObjectByBrush(target,gesture.points,size)}catch(error){
      console.error('Smart object split failed',error);render();notify('Не удалось разделить объект. Возможно, он использует изображение с ограниченным доступом.');return
    }
    if(!result.ok){render();notify(result.reason);return}
    const index=objects.findIndex(object=>object.id===target.id);
    if(index<0){render();notify('Объект изменился до завершения разделения');return}
    snapshot();objects.splice(index,1,...result.fragments);
    selectedIds=new Set([result.cutFragmentId]);selectedId=result.cutFragmentId;
    markLearningComplete('Разделить объект');finishChange();notify(`Часть вырезана отдельно; осталось частей: ${result.remainingCount}`)
  }
  function finishPolygonLasso(){
    const gesture=lassoSelection;
    if(!gesture?.polygon)return false;
    lassoSelection=null;
    if(gesture.points.length<3){notify('Для фигуры нужно минимум 3 вершины');render();return true}
    const points=gesture.points.map(point=>({x:point.x,y:point.y}));
    const xs=points.map(point=>point.x),ys=points.map(point=>point.y),minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys);
    const fillEnabled=$('fillEnabled').checked;
    const object={id:crypto.randomUUID(),type:'polygon',points,x:minX,y:minY,x2:maxX,y2:maxY,fill:fillEnabled?fillColor.value:'transparent',fillEnabled,fillOpacity:settings.fill_opacity??100,fillGradient:fillEnabled&&settings.fill_gradient_enabled?gradientForObject():undefined,fillPattern:fillEnabled?patternForObject():null,stroke:strokeColor.value,strokeEnabled:true,strokeOpacity:settings.stroke_opacity??100,width:settings.shape_stroke_width,opacity:Number($('opacity').value),dash:$('strokeStyle').value==='solid'?'solid':$('strokeStyle').value,shadowEnabled:settings.shadow_enabled===true,shadowColor:settings.shadow_color,layer:activeLayer,frame:currentFrame};
    snapshot();objects.push(object);selectedIds=new Set([object.id]);selectedId=object.id;markLearningComplete('Нарисовать фигуру');finishChange();notify(fillEnabled?'Многоугольник с заливкой нарисован':'Многоугольник без заливки нарисован');return true
  }
  function finishFreeLassoSelection(){
    const gesture=lassoSelection;
    if(!gesture||gesture.polygon)return false;
    lassoSelection=null;
    if(gesture.points.length>=3){
      const matches=currentObjects().filter(object=>isSelectableObject(object)&&lassoIntersectsObject(gesture.points,object)).map(object=>object.id);
      setSelectionOperation(matches,gesture.mode);materializeGeneratedSelection()
    }
    render();return true
  }
  function polygonRings(object){
    if(typeof FloxVectorGeometry!=='undefined')return FloxVectorGeometry.polygonRings(object);
    if(Array.isArray(object?.rings))return object.rings;
    return Array.isArray(object?.points)?[object.points]:[]
  }
  function polygonNodeRefs(object){
    return polygonRings(object).flatMap((ring,ringIndex)=>ring.map((point,pointIndex)=>({point,ringIndex,pointIndex})))
  }
  function transformPolygonNode(point,transformPoint){
    const transformed=transformPoint(point);
    for(const key of ['inHandle','outHandle']){
      const handle=point[key];
      if(handle){
        const control=transformPoint({x:point.x+handle.x,y:point.y+handle.y});
        transformed[key]={x:control.x-transformed.x,y:control.y-transformed.y}
      }
    }
    return transformed
  }
  function storePolygonRings(object,rings){
    const keepRings=Array.isArray(object.rings)||rings.length!==1;
    if(keepRings){object.rings=rings;delete object.points}
    else{object.points=rings[0];delete object.rings}
    if(rings.length){
      const bounds=FloxVectorGeometry.boundsOf(rings.flat());
      object.x=bounds.x;object.y=bounds.y;object.x2=bounds.x2;object.y2=bounds.y2
    }
  }
  function polygonContains(point,rings){
    return rings.reduce((inside,ring)=>pointInPolygon(point,FloxVectorGeometry.flattenRing(ring))?!inside:inside,false)
  }
  function objectBounds(o){
    if(o.type==='polygon'&&polygonRings(o).length){
      const bounds=FloxVectorGeometry.boundsOf(polygonRings(o).flat());
      return {x:bounds.x,y:bounds.y,w:bounds.x2-bounds.x,h:bounds.y2-bounds.y}
    }
    if(o.type==='stroke'||o.type==='blur'||o.type==='eraser'){
      const points=o.points||[];
      if(!points.length)return {x:0,y:0,w:0,h:0};
      const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
      const x=Math.min(...xs),y=Math.min(...ys);
      return {x,y,w:Math.max(1,Math.max(...xs)-x),h:Math.max(1,Math.max(...ys)-y)};
    }
    if(o.type==='text'){
      const w=Math.max(40,(o.text||'Текст').length*(o.textSize||36)*.58)*Math.max(.01,Number(o.textScaleX)||1);
      const h=(o.textSize||36)*1.25;
      return {x:o.x,y:o.y,w,h};
    }
    return {x:Math.min(o.x,o.x2??o.x),y:Math.min(o.y,o.y2??o.y),w:Math.abs((o.x2??o.x)-o.x),h:Math.abs((o.y2??o.y)-o.y)};
  }
  function translateBlurEffects(object,dx,dy){
    object.blurEffects?.forEach(effect=>effect.strokes?.forEach(points=>points.forEach(point=>{point.x+=dx;point.y+=dy})))
  }
  function translateObjectGeometry(object,dx,dy){
    if(['stroke','blur','eraser'].includes(object.type)){
      (object.points||[]).forEach(point=>{point.x+=dx;point.y+=dy})
    }else if(object.type==='polygon'&&polygonRings(object).length){
      const rings=polygonRings(object);
      rings.forEach(ring=>ring.forEach(point=>{point.x+=dx;point.y+=dy}));
      storePolygonRings(object,rings)
    }else{
      if(Number.isFinite(object.x))object.x+=dx;
      if(Number.isFinite(object.y))object.y+=dy;
      if(Number.isFinite(object.x2))object.x2+=dx;
      if(Number.isFinite(object.y2))object.y2+=dy
    }
    translateBlurEffects(object,dx,dy)
  }
  function refreshObjectIds(object){
    object.id=crypto.randomUUID();
    if(Array.isArray(object.children))object.children.forEach(refreshObjectIds);
    return object
  }
  function cloneObjectToFrame(object,frame){
    const clone=refreshObjectIds(JSON.parse(JSON.stringify(object)));
    setObjectLayerAndFrame(clone,object.layer,frame);
    delete clone.generatedTween;
    return clone
  }
  function setObjectLayerAndFrame(object,layer,frame){
    object.layer=layer;object.frame=frame;
    if(Array.isArray(object.children))object.children.forEach(child=>setObjectLayerAndFrame(child,layer,frame))
  }
  function objectContainsEraser(object){
    return object.isEraser===true||object.type==='eraser'||(Array.isArray(object.children)&&object.children.some(objectContainsEraser))
  }
  function pointInPolygon(point,polygon){
    let inside=false;
    for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
      const a=polygon[i],b=polygon[j];
      if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside
  }
  function segmentsIntersect(a,b,c,d){
    const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    const onSegment=(p,q,r)=>q.x>=Math.min(p.x,r.x)-.001&&q.x<=Math.max(p.x,r.x)+.001&&q.y>=Math.min(p.y,r.y)-.001&&q.y<=Math.max(p.y,r.y)+.001;
    const abC=cross(a,b,c),abD=cross(a,b,d),cdA=cross(c,d,a),cdB=cross(c,d,b);
    return abC*abD<0&&cdA*cdB<0||Math.abs(abC)<.001&&onSegment(a,c,b)||Math.abs(abD)<.001&&onSegment(a,d,b)||Math.abs(cdA)<.001&&onSegment(c,a,d)||Math.abs(cdB)<.001&&onSegment(c,b,d)
  }
  function simplifySelectedPolygon(){
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>['rect','roundrect','ellipse','triangle','polygon','star'].includes(object.type));
    if(!selection.length){notify('Выберите многоугольник для упрощения');return}
    const tolerance=Math.max(1,Math.min(100,Number($('vectorSimplifyTolerance')?.value)||8));
    let simplified;
    try{simplified=selection.map(object=>FloxVectorGeometry.simplifyRings(FloxVectorGeometry.shapeRings(object),tolerance))}
    catch(error){notify(error.message||'Не удалось упростить контур');return}
    snapshot();
    selection.forEach((object,index)=>{object.type='polygon';storePolygonRings(object,simplified[index]);object.rotation=0});
    finishChange();notify('Контур упрощён')
  }
  function offsetSelectedPolygon(){
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>['rect','roundrect','ellipse','triangle','polygon','star'].includes(object.type));
    if(!selection.length){notify('Выберите многоугольник для Offset path');return}
    const input=Number($('vectorOffsetDistance')?.value);
    if(!Number.isFinite(input)){notify('Укажите конечное расстояние Offset');return}
    const distance=Math.max(-200,Math.min(200,input));
    if(distance===0){notify('Расстояние Offset равно нулю');return}
    let offset;
    try{offset=selection.map(object=>FloxVectorGeometry.offsetRings(FloxVectorGeometry.shapeRings(object),distance))}
    catch(error){notify(error.message||'Не удалось создать Offset path');return}
    snapshot();
    selection.forEach((object,index)=>{object.type='polygon';storePolygonRings(object,offset[index]);object.rotation=0});
    finishChange();notify('Offset path применён')
  }
  function lassoIntersectsObject(polygon,object){
    const bounds=objectBounds(object),left=bounds.x,top=bounds.y,right=left+bounds.w,bottom=top+bounds.h;
    if(object.type==='stroke'){
      const points=object.points||[];
      if(points.some(point=>pointInPolygon(point,polygon)))return true;
      for(let i=1;i<points.length;i++)for(let j=0;j<polygon.length;j++)if(segmentsIntersect(points[i-1],points[i],polygon[j],polygon[(j+1)%polygon.length]))return true;
      return false
    }
    if(object.type==='polygon'&&polygonRings(object).length){
      const rings=FloxVectorGeometry.shapeRings(object).map(ring=>FloxVectorGeometry.flattenRing(ring));
      if(rings.some(ring=>ring.some(point=>pointInPolygon(point,polygon)))||polygon.some(point=>polygonContains(point,rings)))return true;
      for(const ring of rings)for(let i=0;i<ring.length;i++)for(let j=0;j<polygon.length;j++)if(segmentsIntersect(ring[i],ring[(i+1)%ring.length],polygon[j],polygon[(j+1)%polygon.length]))return true;
      return false
    }
    const corners=[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
    if(pointInPolygon({x:(left+right)/2,y:(top+bottom)/2},polygon)||corners.some(point=>pointInPolygon(point,polygon))||polygon.some(point=>point.x>=left&&point.x<=right&&point.y>=top&&point.y<=bottom))return true;
    for(let i=0;i<polygon.length;i++)for(let j=0;j<corners.length;j++)if(segmentsIntersect(polygon[i],polygon[(i+1)%polygon.length],corners[j],corners[(j+1)%corners.length]))return true;
    return false
  }
  function fitStrokeLine(points,jitter,sensitivity,forced=false){
    if(points.length<2)return null;
    const center=points.reduce((sum,point)=>({x:sum.x+point.x/points.length,y:sum.y+point.y/points.length}),{x:0,y:0});
    let xx=0,yy=0,xy=0;
    points.forEach(point=>{const x=point.x-center.x,y=point.y-center.y;xx+=x*x;yy+=y*y;xy+=x*y});
    const angle=Math.atan2(2*xy,xx-yy)/2,axis={x:Math.cos(angle),y:Math.sin(angle)},normal={x:-axis.y,y:axis.x};
    let min=Infinity,max=-Infinity,squaredError=0,maxError=0;
    for(const point of points){
      const dx=point.x-center.x,dy=point.y-center.y,along=dx*axis.x+dy*axis.y,across=Math.abs(dx*normal.x+dy*normal.y);
      min=Math.min(min,along);max=Math.max(max,along);squaredError+=across*across;maxError=Math.max(maxError,across);
    }
    const length=max-min;
    if(length<=jitter*2)return null;
    const tolerance=forced?Math.max(jitter*(1+sensitivity*.015),length*(.06+sensitivity*.0008)):jitter*(.75+sensitivity*.75);
    if(Math.sqrt(squaredError/points.length)>tolerance*(forced ? .75 : .55)||maxError>tolerance*(forced ? 1.8 : 1))return null;
    return {x:center.x+axis.x*min,y:center.y+axis.y*min,x2:center.x+axis.x*max,y2:center.y+axis.y*max}
  }
  function rdpSimplify(points,epsilon){
    if(points.length<=2||epsilon<=0)return points.map(p=>({...p}));
    const keep=new Uint8Array(points.length);keep[0]=1;keep[points.length-1]=1;
    const stack=[[0,points.length-1]];
    while(stack.length){
      const [start,end]=stack.pop();
      if(end-start<2)continue;
      const a=points[start],b=points[end],dx=b.x-a.x,dy=b.y-a.y,lenSq=dx*dx+dy*dy;
      let maxDist=0,maxIdx=-1;
      for(let i=start+1;i<end;i++){
        const p=points[i];
        const d=lenSq>1e-6?Math.abs(dy*p.x-dx*p.y+b.x*a.y-b.y*a.x)/Math.sqrt(lenSq):Math.hypot(p.x-a.x,p.y-a.y);
        if(d>maxDist){maxDist=d;maxIdx=i}
      }
      if(maxDist>epsilon&&maxIdx>=0){keep[maxIdx]=1;stack.push([start,maxIdx],[maxIdx,end])}
    }
    return points.filter((_,i)=>keep[i]).map(p=>({...p}))
  }
  function softenStrokePoints(points,passes,blend){
    let result=points.map(point=>({...point}));
    for(let pass=0;pass<passes;pass++){
      const next=result.map(point=>({...point}));
      for(let i=1;i<result.length-1;i++){
        const previous=result[i-1],current=result[i],following=result[i+1];
        const averageX=(previous.x+2*current.x+following.x)/4,averageY=(previous.y+2*current.y+following.y)/4;
        const averagePressure=((previous.pressure??1)+2*(current.pressure??1)+(following.pressure??1))/4;
        next[i]={x:current.x+(averageX-current.x)*blend,y:current.y+(averageY-current.y)*blend,pressure:Math.max(.08,Math.min(1,(current.pressure??1)+(averagePressure-(current.pressure??1))*blend))}
      }
      result=next
    }
    return result
  }
  function pointAtArcOffset(points,index,offsetDist,closed){
    const n=points.length,dir=offsetDist>=0?1:-1;
    let remaining=Math.abs(offsetDist),cur=index,steps=0;
    while(steps<n){
      const next=closed?(cur+dir+n)%n:cur+dir;
      if(next<0||next>=n)break;
      const d=Math.hypot(points[next].x-points[cur].x,points[next].y-points[cur].y);
      if(d>=remaining&&d>1e-6){
        const t=remaining/d;
        return {x:points[cur].x+(points[next].x-points[cur].x)*t,y:points[cur].y+(points[next].y-points[cur].y)*t}
      }
      remaining-=d;cur=next;steps++
    }
    return points[cur]
  }
  function detectStrokeCorners(points,windowDist,angleThresholdDeg){
    if(points.length<5)return [];
    const angles=new Float32Array(points.length);
    for(let i=1;i<points.length-1;i++){
      const prev=pointAtArcOffset(points,i,-windowDist,false),next=pointAtArcOffset(points,i,windowDist,false);
      const v1x=points[i].x-prev.x,v1y=points[i].y-prev.y,v2x=next.x-points[i].x,v2y=next.y-points[i].y;
      const l1=Math.hypot(v1x,v1y),l2=Math.hypot(v2x,v2y);
      if(l1<windowDist*.35||l2<windowDist*.35)continue;
      const dot=Math.max(-1,Math.min(1,(v1x*v2x+v1y*v2y)/(l1*l2)));
      angles[i]=Math.acos(dot)*180/Math.PI
    }
    const corners=[];
    for(let i=2;i<points.length-2;i++){
      if(angles[i]<angleThresholdDeg)continue;
      if(angles[i]>=angles[i-1]&&angles[i]>=angles[i+1]){
        const lastCorner=corners.length?points[corners[corners.length-1]]:points[0];
        if(Math.hypot(points[i].x-lastCorner.x,points[i].y-lastCorner.y)>=windowDist*.8)corners.push(i)
      }
    }
    return corners
  }
  function catmullRomSegment(points,stepPx=5,closed=false){
    if(points.length<=2)return points.map(p=>({...p}));
    const n=points.length,result=[];
    const getPt=i=>closed?points[(i%n+n)%n]:points[Math.max(0,Math.min(n-1,i))];
    const count=closed?n:n-1;
    for(let i=0;i<count;i++){
      const p0=getPt(i-1),p1=getPt(i),p2=getPt(i+1),p3=getPt(i+2);
      const segLen=Math.hypot(p2.x-p1.x,p2.y-p1.y);
      const steps=Math.max(1,Math.min(24,Math.ceil(segLen/stepPx)));
      for(let s=0;s<steps;s++){
        const t=s/steps,t2=t*t,t3=t2*t;
        const x=.5*((2*p1.x)+(-p0.x+p2.x)*t+(2*p0.x-5*p1.x+4*p2.x-p3.x)*t2+(-p0.x+3*p1.x-3*p2.x+p3.x)*t3);
        const y=.5*((2*p1.y)+(-p0.y+p2.y)*t+(2*p0.y-5*p1.y+4*p2.y-p3.y)*t2+(-p0.y+3*p1.y-3*p2.y+p3.y)*t3);
        const pr0=p0.pressure??1,pr1=p1.pressure??1,pr2=p2.pressure??1,pr3=p3.pressure??1;
        const pressure=Math.max(.08,Math.min(1,.5*((2*pr1)+(-pr0+pr2)*t+(2*pr0-5*pr1+4*pr2-pr3)*t2+(-pr0+3*pr1-3*pr2+pr3)*t3)));
        result.push({x,y,pressure})
      }
    }
    if(!closed)result.push({...points[n-1]});
    else if(result.length)result.push({...result[0]});
    return result
  }
  function isSegmentStraight(seg,tolerance){
    if(seg.length<=2)return true;
    const a=seg[0],b=seg[seg.length-1],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    if(len<1)return true;
    let maxDev=0,sumSq=0;
    for(let i=1;i<seg.length-1;i++){
      const d=Math.abs(dy*seg[i].x-dx*seg[i].y+b.x*a.y-b.y*a.x)/len;
      maxDev=Math.max(maxDev,d);sumSq+=d*d
    }
    const rms=Math.sqrt(sumSq/Math.max(1,seg.length-2));
    return rms<=tolerance*.65&&maxDev<=tolerance*1.25
  }
  function smoothStroke(stroke,forced=false){
    const selectedMode=forced?'auto':settings.curve_smoothing_enabled===false?'off':settings.curve_smoothing;
    const floxAi=selectedMode==='flox_ai',mode=floxAi?'auto':selectedMode,points=stroke.points||[];
    if((mode==='off'||mode==='manual')&&!forced||points.length<2)return stroke;
    const sensitivity=(settings.smoothing_sensitivity??50)/100,jitter=Math.max(1,Number(settings.smoothing_jitter_threshold)||6);
    const first=points[0],last=points[points.length-1];
    const bounds=points.reduce((b,p)=>({minX:Math.min(b.minX,p.x),maxX:Math.max(b.maxX,p.x),minY:Math.min(b.minY,p.y),maxY:Math.max(b.maxY,p.y)}),{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity});
    const {minX,maxX,minY,maxY}=bounds,w=maxX-minX,h=maxY-minY,diagonal=Math.max(1,Math.hypot(w,h));
    const closed=points.length>=8&&Math.hypot(first.x-last.x,first.y-last.y)<Math.max(24,stroke.width*2.5,diagonal*.12);
    const geometryThreshold=Math.max((forced||floxAi)?0.14:0,.028+sensitivity*.075+jitter/diagonal*.18);
    if(closed&&points.length>=12&&['geometry','auto'].includes(mode)){
      const cx=(minX+maxX)/2,cy=(minY+maxY)/2,rx=Math.max(1,w/2),ry=Math.max(1,h/2);
      const radial=points.map(p=>Math.sqrt(((p.x-cx)/rx)**2+((p.y-cy)/ry)**2));
      const error=radial.reduce((sum,value)=>sum+Math.abs(value-1),0)/radial.length;
      if(error<geometryThreshold){
        const aspect=Math.max(w,h)/Math.max(1,Math.min(w,h));
        if(aspect<1.12){const side=(w+h)/2;return {...stroke,type:'ellipse',x:cx-side/2,y:cy-side/2,x2:cx+side/2,y2:cy+side/2,points:undefined,pressureEnabled:false}}
        return {...stroke,type:'ellipse',x:minX,y:minY,x2:maxX,y2:maxY,points:undefined,pressureEnabled:false}
      }
      if(w>1&&h>1){
        let edgeError=0;const counts=[0,0,0,0];
        for(const point of points){const distances=[Math.abs(point.x-minX),Math.abs(point.x-maxX),Math.abs(point.y-minY),Math.abs(point.y-maxY)],nearest=distances.indexOf(Math.min(...distances));edgeError+=distances[nearest]/diagonal;counts[nearest]++}
        if(edgeError/points.length<geometryThreshold*.5&&counts.every(count=>count/points.length>.05))return {...stroke,type:'rect',x:minX,y:minY,x2:maxX,y2:maxY,points:undefined,pressureEnabled:false};
      }
    }
    if(!closed&&w>jitter*2&&h>jitter*2&&['curves','geometry','auto'].includes(mode)){
      const horizontal=Math.abs(first.x-minX)<w*.25&&Math.abs(last.x-maxX)<w*.25||Math.abs(last.x-minX)<w*.25&&Math.abs(first.x-maxX)<w*.25;
      const baseY=(first.y+last.y)/2,baseYEdge=Math.abs(baseY-maxY)<Math.abs(baseY-minY)?maxY:minY;
      const endpointsNearBase=Math.abs(first.y-baseYEdge)<h*.24&&Math.abs(last.y-baseYEdge)<h*.24;
      const vertical=Math.abs(first.y-minY)<h*.25&&Math.abs(last.y-maxY)<h*.25||Math.abs(last.y-minY)<h*.25&&Math.abs(first.y-maxY)<h*.25;
      const baseX=(first.x+last.x)/2,baseXEdge=Math.abs(baseX-maxX)<Math.abs(baseX-minX)?maxX:minX;
      const verticalEndpointsNearBase=Math.abs(first.x-baseXEdge)<w*.24&&Math.abs(last.x-baseXEdge)<w*.24;
      let arcError=Infinity,arcPoints=null;
      const avgPressure=points.reduce((sum,p)=>sum+(p.pressure??1),0)/points.length;
      if(horizontal&&endpointsNearBase&&w/h>1.15&&w/h<4){
        const cx=(minX+maxX)/2,rx=w/2,ry=h,upper=baseYEdge===maxY;
        arcError=points.reduce((sum,p)=>sum+Math.abs(Math.hypot((p.x-cx)/rx,(p.y-baseYEdge)/ry)-1),0)/points.length;
        if(arcError<geometryThreshold){
          const forward=first.x<last.x,samples=Math.max(24,Math.min(120,points.length));
          arcPoints=Array.from({length:samples},(_,i)=>{const t=i/(samples-1),angle=forward?Math.PI*(1-t):Math.PI*t;return {x:cx+rx*Math.cos(angle),y:baseYEdge+(upper?-1:1)*ry*Math.sin(angle),pressure:avgPressure}})
        }
      }else if(vertical&&verticalEndpointsNearBase&&h/w>1.15&&h/w<4){
        const cy=(minY+maxY)/2,ry=h/2,rx=w,side=baseXEdge===maxX?1:-1;
        arcError=points.reduce((sum,p)=>sum+Math.abs(Math.hypot((p.x-baseXEdge)/rx,(p.y-cy)/ry)-1),0)/points.length;
        if(arcError<geometryThreshold){
          const forward=first.y<last.y,samples=Math.max(24,Math.min(120,points.length));
          arcPoints=Array.from({length:samples},(_,i)=>{const t=i/(samples-1),angle=forward?Math.PI*(1-t):Math.PI*t;return {x:baseXEdge+side*rx*Math.sin(angle),y:cy+ry*Math.cos(angle),pressure:avgPressure}})
        }
      }
      if(arcPoints&&(mode!=='curves'||arcError<geometryThreshold))return {...stroke,points:arcPoints};
    }
    if(['straight','geometry','auto'].includes(mode)||forced){
      const line=fitStrokeLine(points,jitter,sensitivity,forced||floxAi);
      if(line)return {...stroke,type:'line',...line,points:undefined,pressureEnabled:false};
    }
    const windowDist=Math.max(8,jitter*(mode==='light'?1.4:mode==='strong'?2:1.8));
    const angleThreshold=mode==='light'?68-sensitivity*12:mode==='strong'?78-sensitivity*12:mode==='auto'?56-sensitivity*8:54;
    const corners=detectStrokeCorners(points,windowDist,angleThreshold);
    const splitIndices=[0,...corners,points.length-1];
    const epsilon=mode==='light'?Math.max(.5,jitter*(.22+sensitivity*.28)):mode==='strong'?Math.max(.8,jitter*(.35+sensitivity*.6)):Math.max(.8,jitter*(.22+sensitivity*.42));
    const straightTol=jitter*(.55+sensitivity*.75);
    const allowStraightSegments=['straight','strong','geometry','auto'].includes(mode)||forced;
    const output=[];
    for(let s=0;s<splitIndices.length-1;s++){
      const seg=points.slice(splitIndices[s],splitIndices[s+1]+1);
      if(seg.length<2)continue;
      let processed;
      if(mode==='straight'||(allowStraightSegments&&seg.length>=3&&isSegmentStraight(seg,straightTol))){
        processed=[{...seg[0]},{...seg[seg.length-1]}]
      }else{
        const simplified=rdpSimplify(seg,epsilon);
        const softened=softenStrokePoints(simplified,mode==='light'?1:2,mode==='light' ? 0.65 : 0.8);
        processed=catmullRomSegment(softened,mode==='light'?4:5,closed&&splitIndices.length===2)
      }
      if(s>0&&processed.length)processed=processed.slice(1);
      output.push(...processed)
    }
    if(output.length<2)return stroke;
    return {...stroke,points:output.slice(0,8000)};
  }
  function snapStrokeToGrid(stroke){
    if(!settings.grid_snap_enabled||stroke.type!=='stroke'||!Array.isArray(stroke.points))return stroke;
    const points=[];
    stroke.points.forEach(point=>{
      const snapped={...point,...snapPoint(point)};
      const previous=points[points.length-1];
      if(previous&&previous.x===snapped.x&&previous.y===snapped.y)previous.pressure=snapped.pressure;
      else points.push(snapped)
    });
    return {...stroke,points}
  }
  function snapStraightDiagonalStroke(stroke,rawPoints){
    if(!settings.grid_snap_enabled||settings.grid_diagonals_enabled!==true||stroke.type!=='stroke'||!Array.isArray(rawPoints)||rawPoints.length<2)return null;
    const first=rawPoints[0],last=rawPoints[rawPoints.length-1],dx=last.x-first.x,dy=last.y-first.y,length=Math.hypot(dx,dy),step=Math.max(10,Number(settings.grid_size)||100);
    if(length<Math.max(16,step*.3)||Math.abs(Math.abs(dx)-Math.abs(dy))>Math.max(8,length*.14)||!isSegmentStraight(rawPoints,Math.max(5,Math.min(24,step*.18))))return null;
    const positiveSlope=dx*dy>0,lineOffset=Math.round((positiveSlope?first.x-first.y:first.x+first.y)/step)*step;
    const points=rawPoints.slice(0,8000).map(point=>{
      if(positiveSlope){
        const position=(point.x+point.y)/2;
        return {...point,x:position+lineOffset/2,y:position-lineOffset/2}
      }
      const x=(point.x-point.y+lineOffset)/2;
      return {...point,x,y:lineOffset-x}
    });
    const result={...stroke,points};delete result.rawPoints;return result
  }
  function fillHit(p,object){
    if(!['rect','roundrect','ellipse','triangle','polygon','star','text'].includes(object.type))return false;
    const bounds=objectBounds(object),cx=bounds.x+bounds.w/2,cy=bounds.y+bounds.h/2,rotation=-(object.rotation||0)*Math.PI/180;
    const dx=p.x-cx,dy=p.y-cy,local={x:cx+dx*Math.cos(rotation)-dy*Math.sin(rotation),y:cy+dx*Math.sin(rotation)+dy*Math.cos(rotation)};
    const {x,y,w,h}=bounds;
    if(local.x<x||local.x>x+w||local.y<y||local.y>y+h)return false;
    if(object.type==='ellipse'){const nx=(local.x-(x+w/2))/Math.max(1,w/2),ny=(local.y-(y+h/2))/Math.max(1,h/2);return nx*nx+ny*ny<=1}
    if(object.type==='rect'||object.type==='roundrect'){
      const defaultRadius=object.type==='roundrect'?18:0,radius=Math.min(Math.max(0,Number(object.cornerRadius??defaultRadius)||0),w/2,h/2);
      if(radius===0)return true;
      const nearestX=Math.max(x+radius,Math.min(x+w-radius,local.x)),nearestY=Math.max(y+radius,Math.min(y+h-radius,local.y));
      return Math.hypot(local.x-nearestX,local.y-nearestY)<=radius
    }
    if(object.type==='polygon'&&polygonRings(object).length)return polygonContains(local,polygonRings(object));
    if(['triangle','polygon','star'].includes(object.type)){
      const sides=object.type==='triangle'?3:object.type==='star'?10:6,vertices=Array.from({length:sides},(_,i)=>{const angle=-Math.PI/2+i*Math.PI*2/sides,radius=object.type==='star'&&i%2===1?.43:1;return {x:x+w/2+Math.cos(angle)*w/2*radius,y:y+h/2+Math.sin(angle)*h/2*radius}});
      let inside=false;
      for(let i=0,j=vertices.length-1;i<vertices.length;j=i++){const a=vertices[i],b=vertices[j];if((a.y>local.y)!==(b.y>local.y)&&local.x<(b.x-a.x)*(local.y-a.y)/(b.y-a.y)+a.x)inside=!inside}
      return inside
    }
    return true
  }
  function hasOverlayAbove(p,target,frameObjects){
    const index=frameObjects.indexOf(target);
    if(index<0)return false;
    for(let i=index+1;i<frameObjects.length;i++){
      const other=frameObjects[i];
      if(other.type==='image')continue;
      const b=objectBounds(other),pad=Math.max(4,(other.width||2)/2+2);
      if(p.x>=b.x-pad&&p.x<=b.x+b.w+pad&&p.y>=b.y-pad&&p.y<=b.y+b.h+pad)return true
    }
    return false
  }
  function insertFillObject(fillObj,minX,minY,maxX,maxY){
    const strokeIndex=objects.findIndex(o=>{
      if(o.frame!==currentFrame||o.layer!==activeLayer)return false;
      if(!['stroke','line'].includes(o.type))return false;
      const b=objectBounds(o),pad=Math.max(4,(o.width||2)/2);
      return !(b.x+b.w+pad<minX||b.x-pad>maxX+1||b.y+b.h+pad<minY||b.y-pad>maxY+1)
    });
    if(strokeIndex>=0)objects.splice(strokeIndex,0,fillObj);
    else objects.push(fillObj)
  }
  function fillClosedRegion(p,frameObjects){
    if(frameObjects.some(object=>object.type==='image'&&(!imageCache.get(object.src)?.complete||!imageCache.get(object.src)?.naturalWidth))){notify('Дождитесь загрузки изображений на кадре и повторите заливку');return false}
    if(!frameObjects.length){
      snapshot();settings.background_color=fillColor.value;$('backgroundColor').value=settings.background_color;finishChange();notify('Заливка фона изменена');return true
    }
    if(layers.find(layer=>layer.id===activeLayer)?.locked){notify('Активный слой заблокирован');return false}
    const scene=document.createElement('canvas');scene.width=canvas.width;scene.height=canvas.height;
    const sceneContext=scene.getContext('2d',{willReadFrequently:true});sceneContext.fillStyle=settings.background_color||'#fbfaf7';sceneContext.fillRect(0,0,scene.width,scene.height);
    renderFrameObjects(sceneContext,frameObjects);
    const pixels=sceneContext.getImageData(0,0,scene.width,scene.height),data=pixels.data,width=scene.width,height=scene.height,size=width*height;
    const startX=Math.floor(p.x),startY=Math.floor(p.y);
    if(startX<0||startY<0||startX>=width||startY>=height)return false;
    const startIndex=startY*width+startX,seedIndex=startIndex*4,seedR=data[seedIndex],seedG=data[seedIndex+1],seedB=data[seedIndex+2];
    const background=parseInt((settings.background_color||'#fbfaf7').slice(1),16),backgroundR=background>>16,backgroundG=(background>>8)&255,backgroundB=background&255;
    let hasVisibleSceneContent=false;
    for(let offset=0;offset<data.length;offset+=4){
      if(Math.abs(data[offset]-backgroundR)>4||Math.abs(data[offset+1]-backgroundG)>4||Math.abs(data[offset+2]-backgroundB)>4){hasVisibleSceneContent=true;break}
    }
    if(!hasVisibleSceneContent){
      snapshot();settings.background_color=fillColor.value;$('backgroundColor').value=settings.background_color;finishChange();notify('Заливка фона изменена');return true
    }
    const seedHasVisibleContent=Math.abs(seedR-backgroundR)>8||Math.abs(seedG-backgroundG)>8||Math.abs(seedB-backgroundB)>8;
    const color=parseInt(fillColor.value.slice(1),16),targetR=color>>16,targetG=(color>>8)&255,targetB=color&255;
    if(Math.abs(seedR-targetR)<=4&&Math.abs(seedG-targetG)<=4&&Math.abs(seedB-targetB)<=4){notify('Эта область уже залита выбранным цветом');return false}
    const tolerance=36,region=floodFillColorRegion(data,width,height,startX,startY,tolerance,false);
    if(!region)return false;
    const {visited,regionSize,touchesTop,touchesBottom,touchesLeft,touchesRight,minX,minY,maxX,maxY}=region;
    const colorDistSq=index=>pixelColorDistanceSquared(data,index,seedR,seedG,seedB);
    if(regionSize<16){notify('В этой точке нет области для заливки');return false}
    const allEdges=touchesTop&&touchesBottom&&touchesLeft&&touchesRight;
    if(regionSize>size*.85||(allEdges&&regionSize>size*.45)){
      if(!seedHasVisibleContent){
        snapshot();settings.background_color=fillColor.value;$('backgroundColor').value=settings.background_color;finishChange();notify('Заливка фона изменена');return true
      }
      notify('Контур открыт или выходит за край холста — замкните его перед заливкой');return false
    }
    const padMinX=Math.max(0,minX-1),padMinY=Math.max(0,minY-1),padMaxX=Math.min(width-1,maxX+1),padMaxY=Math.min(height-1,maxY+1);
    const boxWidth=padMaxX-padMinX+1,boxHeight=padMaxY-padMinY+1,output=document.createElement('canvas');output.width=boxWidth;output.height=boxHeight;
    const outputContext=output.getContext('2d'),imageData=outputContext.createImageData(boxWidth,boxHeight);
    for(let y=padMinY;y<=padMaxY;y++)for(let x=padMinX;x<=padMaxX;x++){
      const sourceIndex=y*width+x,offset=((y-padMinY)*boxWidth+x-padMinX)*4;
      if(visited[sourceIndex]){
        imageData.data[offset]=targetR;imageData.data[offset+1]=targetG;imageData.data[offset+2]=targetB;imageData.data[offset+3]=255;
        continue
      }
      const touchesVisited=(x>0&&visited[sourceIndex-1])||(x<width-1&&visited[sourceIndex+1])||(y>0&&visited[sourceIndex-width])||(y<height-1&&visited[sourceIndex+width]);
      if(touchesVisited){
        const dist=Math.sqrt(colorDistSq(sourceIndex)),alpha=Math.round(255*Math.max(.35,Math.min(1,1-(dist-tolerance)/180)));
        imageData.data[offset]=targetR;imageData.data[offset+1]=targetG;imageData.data[offset+2]=targetB;imageData.data[offset+3]=alpha
      }
    }
    outputContext.putImageData(imageData,0,0);
    const src=output.toDataURL('image/png');
    if(src.length>12000000){notify('Область слишком велика для сохранения заливки');return false}
    snapshot();
    insertFillObject({id:crypto.randomUUID(),type:'image',src,x:padMinX,y:padMinY,x2:padMaxX+1,y2:padMaxY+1,opacity:100,fillEnabled:true,strokeEnabled:false,width:0,layer:activeLayer,frame:currentFrame},padMinX,padMinY,padMaxX,padMaxY);
    finishChange();notify('Замкнутая область залита на активном слое');return true
  }
  function fillAt(p){
    const frameObjects=currentObjects(),found=[...frameObjects].reverse().find(object=>fillHit(p,object));
    if(found&&!hasOverlayAbove(p,found,frameObjects)){
      if(found.locked||layers.find(layer=>layer.id===found.layer)?.locked){notify('Нельзя изменить заливку на заблокированном слое');return}
      snapshot();found.fill=fillColor.value;found.fillEnabled=true;delete found.fillGradient;finishChange();notify('Заливка объекта изменена');return
    }
    fillClosedRegion(p,frameObjects)
  }
  function beginRotationControl(p){
    for(const object of currentSelection()){
      if(object.locked||layers.find(layer=>layer.id===object.layer)?.locked)continue;
      const b=objectBounds(object),cx=b.x+b.w/2,cy=b.y+b.h/2,rotation=-(object.rotation||0)*Math.PI/180;
      const dx=p.x-cx,dy=p.y-cy,local={x:cx+dx*Math.cos(rotation)-dy*Math.sin(rotation),y:cy+dx*Math.sin(rotation)+dy*Math.cos(rotation)};
      const controls=rotationControlLayout(b.x-6,b.y-6,b.w+12);
      if(Math.hypot(local.x-controls.left.x,local.y-controls.left.y)<=controls.radius){rotateSelection(-15);return true}
      if(Math.hypot(local.x-controls.right.x,local.y-controls.right.y)<=controls.radius){rotateSelection(15);return true}
    }
    if(selectedIds.size!==1||!selectedId)return false;
    const object=objects.find(item=>item.id===selectedId);
    if(!object||object.locked||layers.find(layer=>layer.id===object.layer)?.locked)return false;
    const b=objectBounds(object),cx=b.x+b.w/2,cy=b.y+b.h/2,rotation=object.rotation||0;
    const dx=p.x-cx,dy=p.y-cy,r=-rotation*Math.PI/180;
    const local={x:cx+dx*Math.cos(r)-dy*Math.sin(r),y:cy+dx*Math.sin(r)+dy*Math.cos(r)};
    const controls=rotationControlLayout(b.x-6,b.y-6,b.w+12);
    if(Math.hypot(local.x-controls.rotate.x,local.y-controls.rotate.y)>controls.radius)return false;
    transformState={object,handle:'rotate',original:JSON.parse(JSON.stringify(object)),bounds:b,center:{x:cx,y:cy},pointerAngle:Math.atan2(p.y-cy,p.x-cx),startRotation:Number(object.rotation)||0};
    snapshot();return true
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button===1||spacePanning){e.preventDefault();return}
    if(e.button!==0)return;
    let p=point(e);canvas.setPointerCapture(e.pointerId);
    if(nodeEditObjectId){
      const object=objects.find(item=>item.id===nodeEditObjectId),rect=canvas.getBoundingClientRect();
      if(!object||object.type!=='polygon'||!polygonRings(object).length){
        nodeEditObjectId=null;nodeEditIndex=-1
      }else{
        const refs=polygonNodeRefs(object),selectedRef=refs[nodeEditIndex];
        if(selectedRef){
          for(const handleKey of ['inHandle','outHandle']){
            const handle=selectedRef.point[handleKey];
            if(!handle)continue;
            const control={x:selectedRef.point.x+handle.x,y:selectedRef.point.y+handle.y};
            if(Math.hypot(control.x-p.x,control.y-p.y)<=18*canvas.width/Math.max(1,rect.width)){
              nodeDrag={pointerId:e.pointerId,object,ringIndex:selectedRef.ringIndex,pointIndex:selectedRef.pointIndex,handleKey,changed:false};
              e.preventDefault();return
            }
          }
        }
        let nearest=-1,nearestDistance=Infinity;
        let nearestRef=null;
        refs.forEach((ref,index)=>{const distance=Math.hypot(ref.point.x-p.x,ref.point.y-p.y);if(distance<nearestDistance){nearest=index;nearestRef=ref;nearestDistance=distance}});
        if(nearestDistance<=18*canvas.width/Math.max(1,rect.width)){
          nodeEditIndex=nearest;nodeDrag={pointerId:e.pointerId,object,ringIndex:nearestRef.ringIndex,pointIndex:nearestRef.pointIndex,changed:false};render()
        }
        e.preventDefault();return
      }
    }
    if(tool==='select'&&beginRotationControl(p))return;
    if(!['select','eyedropper','fill','lasso','polygonLasso','quick','smartSplit','magic','blur','cloneStamp'].includes(tool)&&layers.find(layer=>layer.id===activeLayer)?.locked){notify('Активный слой заблокирован');return}
    if(tool==='lasso'){
      lassoSelection={points:[p],mode:selectionOperationForEvent(e)};
      return
    }
    if(tool==='polygonLasso'){
      if(!lassoSelection?.polygon)lassoSelection={points:[p],cursor:p,mode:selectionOperationForEvent(e),polygon:true};
      else{
        const first=lassoSelection.points[0],last=lassoSelection.points[lassoSelection.points.length-1],rect=canvas.getBoundingClientRect(),closeTolerance=Math.max(8,12*canvas.width/Math.max(1,rect.width));
        if(lassoSelection.points.length>=3&&Math.hypot(p.x-first.x,p.y-first.y)<=closeTolerance){finishPolygonLasso();return}
        if(Math.hypot(p.x-last.x,p.y-last.y)>=2)lassoSelection.points.push(p);
        lassoSelection.cursor=p
      }
      render();return
    }
    if(tool==='quick'){
      quickSelection={points:[p],mode:selectionOperationForEvent(e)};
      render();return
    }
    if(tool==='smartSplit'){
      smartSplitStroke={points:[p]};render();return
    }
    if(tool==='cloneStamp'){
      const image=currentSelection().find(object=>object.type==='image'&&typeof object.src==='string');
      if(!image){notify('Выберите растровое изображение для штампа клонирования');return}
      if(image.locked||layers.find(layer=>layer.id===image.layer)?.locked){notify('Снимите блокировку изображения и его слоя');return}
      const local=imageLocalPoint(image,p),width=Number(image.x2)-Number(image.x),height=Number(image.y2)-Number(image.y);
      if(!local||local.x<0||local.x>width||local.y<0||local.y>height){notify('Кликните внутри границ выбранного изображения');return}
      if(e.altKey){
        e.preventDefault();cloneStampSource={imageId:image.id,source:image.src,x:local.x,y:local.y};
        notify('Источник штампа задан; проведите кистью по области ретуши');render();return
      }
      if(!cloneStampSource||cloneStampSource.imageId!==image.id||cloneStampSource.source!==image.src){
        notify('Задайте источник штампа: удерживайте Alt и щёлкните по изображению');return
      }
      const base=imageCache.get(image.src);
      if(!base?.complete||!base.naturalWidth){notify('Дождитесь загрузки изображения перед ретушью');return}
      cloneStampStroke={pointerId:e.pointerId,object:image,source:image.src,sourcePoint:{x:cloneStampSource.x,y:cloneStampSource.y},points:[local],worldPoints:[p],brushSize:Math.max(1,Math.min(80,Number($('brushSize').value)||8))}
      return
    }
    if(tool==='select'||tool==='eyedropper'){
      let found=[...currentObjects()].reverse().find(o=>isSelectableObject(o)&&hit(p,o));
      if(tool==='eyedropper'){
        let color=null;
        if(found){
          color=(found.fillEnabled!==false&&found.fill&&/^#[0-9a-f]{6}$/i.test(found.fill)?found.fill:(found.stroke||null));
        }else{
          const pixel=ctx.getImageData(Math.max(0,Math.min(canvas.width-1,Math.floor(p.x))),Math.max(0,Math.min(canvas.height-1,Math.floor(p.y))),1,1).data;
          if(pixel[3]>0)color=`#${[pixel[0],pixel[1],pixel[2]].map(value=>value.toString(16).padStart(2,'0')).join('')}`
        }
        if(color){
          const tab=document.querySelector('[data-color-tab].selected')?.dataset.colorTab||'fill';
          const target=tab==='stroke'?strokeColor:tab==='fill'?fillColor:$('shadowColor');
          target.value=color;target.dispatchEvent(new Event('input',{bubbles:true}));
          settings.color_history=[color,...settings.color_history.filter(item=>item!==color)].slice(0,16);save();renderColorSwatches();notify(`Цвет ${color} добавлен в историю`);
        }
        setTool('select');return
      }
      if(tool==='select'&&found?.generatedTween&&!layers.find(layer=>layer.id===found.layer)?.locked){
        snapshot();
        const key=cloneObjectToFrame(found,currentFrame);
        objects.push(key);found=key;finishChange();
      }
      if(tool==='select'&&selectedIds.size===1&&selectedId&&!e.ctrlKey&&!e.metaKey){
        const o=objects.find(x=>x.id===selectedId);
        if(o&&!o.locked&&!layers.find(layer=>layer.id===o.layer)?.locked){
          const b=objectBounds(o),rotation=o.rotation||0;
          const cx=b.x+b.w/2,cy=b.y+b.h/2;
          const toLocal=q=>{const dx=q.x-cx,dy=q.y-cy,r=-rotation*Math.PI/180;return {x:cx+dx*Math.cos(r)-dy*Math.sin(r),y:cy+dx*Math.sin(r)+dy*Math.cos(r)}};
          const lp=toLocal(p),x=b.x-6,y=b.y-6,w=b.w+12,h=b.h+12;
          const handles=[['nw',x,y],['n',x+w/2,y],['ne',x+w,y],['e',x+w,y+h/2],['se',x+w,y+h],['s',x+w/2,y+h],['sw',x,y+h],['w',x,y+h/2]];
          const handle=handles.find(([,hx,hy])=>Math.abs(lp.x-hx)<=8&&Math.abs(lp.y-hy)<=8);
          if(handle){transformState={object:o,handle:handle[0],original:JSON.parse(JSON.stringify(o)),bounds:b,center:{x:cx,y:cy}};snapshot();return}
        }
      }
      const operation=selectionOperationForEvent(e);
      const preserveMultiSelection=Boolean(found&&operation==='replace'&&selectedIds.size>1&&selectedIds.has(found.id));
      if(preserveMultiSelection){
        selectedId=found.id;
      }else if(found||operation==='replace'){
        setSelectionOperation(found?[found.id]:[],operation);
      }
      if(!found){
        marquee={start:p,end:p,mode:operation};
      }
      if(found&&(e.ctrlKey||e.metaKey)){
        markLearningComplete('Попробовать Ctrl+ЛКМ');
      }
      if(found){
        activeLayer=found.layer;renderLayers();
        if(selectedIds.has(found.id)){
          const selection=selectedIds.size>1?currentSelection():[found];
          const movable=selection.filter(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked);
          if(movable.length!==selection.length)notify('Заблокированные объекты нельзя перемещать');
          if(movable.length){movingObject=movable.length===1?movable[0]:movable;moveLast=p;movingDirty=false}
        }
      }render();return
    }
    if(tool==='fill'){fillAt(p);return}
    if(tool==='text'){openTextEditor(snapPoint(p));return}
    if(tool==='magic'){magicSelectAt(p,e);return}
    if(tool==='blur'){
      const editable=currentObjects().filter(o=>!o.isEraser&&o.type!=='eraser'&&!o.generatedTween&&!o.locked&&!layers.find(layer=>layer.id===o.layer)?.locked);
      if(!editable.length){notify('На кадре нет разблокированных объектов для размытия');return}
      blurStroke={points:[p]};render();return
    }
    const freehandTool=['brush','pencil','eraser'].includes(tool),rawStart={...p};
    p=snapPoint(p);drawing=true;start=p;const shapeType=freehandTool?'stroke':tool;
    const pointerPressure=$('pressure').checked&&e.pointerType!=='mouse'?e.pressure:1;
    preview={id:crypto.randomUUID(),type:shapeType,isEraser:tool==='eraser'||undefined,x:p.x,y:p.y,x2:p.x,y2:p.y,points:[{...p,pressure:pointerPressure}],rawPoints:freehandTool?[{...rawStart,pressure:pointerPressure}]:undefined,pressureEnabled:$('pressure').checked,stroke:tool==='eraser'?'#000000':strokeColor.value,fill:$('fillEnabled').checked?fillColor.value:'transparent',fillEnabled:$('fillEnabled').checked,fillOpacity:settings.fill_opacity??100,fillGradient:$('fillEnabled').checked&&settings.fill_gradient_enabled?gradientForObject():undefined,fillPattern:$('fillEnabled').checked?patternForObject():null,strokeEnabled:true,strokeOpacity:settings.stroke_opacity??100,width:freehandTool?Math.max(1,Math.min(80,Number($('brushSize').value)||8)):settings.shape_stroke_width,opacity:Number($('opacity').value),dash:$('strokeStyle').value==='solid'?'solid':$('strokeStyle').value,shadowEnabled:settings.shadow_enabled===true,shadowColor:settings.shadow_color,layer:activeLayer,frame:currentFrame};
    if((tool==='brush'||tool==='pencil')&&['inside','outside'].includes(settings.brush_mode)){
      try{
        const clipMask=createBrushClipMask(p);preview.clipMaskCanvas=clipMask.canvas;preview.clipMaskData=clipMask.dataUrl
      }catch(error){
        drawing=false;start=null;preview=null;notify(error.message||'Не удалось создать маску кисти');render();return
      }
    }
    if(shapeType==='rect'||shapeType==='roundrect')preview.cornerRadius=shapeType==='roundrect'?18:0;
  });
  $('canvasStage').addEventListener('pointerdown',event=>{
    if(event.button!==1&&!spacePanning)return;
    event.preventDefault();panState={pointerId:event.pointerId,x:event.clientX,y:event.clientY,origin:{...panOffset}};
    $('canvasStage').setPointerCapture(event.pointerId);$('canvasStage').classList.add('panning')
  });
  $('canvasStage').addEventListener('pointermove',event=>{
    if(!panState||event.pointerId!==panState.pointerId)return;
    panOffset={x:panState.origin.x+event.clientX-panState.x,y:panState.origin.y+event.clientY-panState.y};applyZoom()
  });
  const stopPanning=event=>{
    if(!panState||event.pointerId!==panState.pointerId)return;
    panState=null;$('canvasStage').classList.remove('panning');
    if($('canvasStage').hasPointerCapture(event.pointerId))$('canvasStage').releasePointerCapture(event.pointerId)
  };
  $('canvasStage').addEventListener('pointerup',stopPanning);$('canvasStage').addEventListener('pointercancel',stopPanning);
  window.addEventListener('keydown',event=>{
    if(event.code==='Space'&&!/INPUT|TEXTAREA|SELECT/.test(event.target?.tagName||'')){spacePanning=true;$('canvasStage').classList.add('space-pan');event.preventDefault()}
  });
  window.addEventListener('keyup',event=>{if(event.code==='Space'){spacePanning=false;$('canvasStage').classList.remove('space-pan')}});
  window.addEventListener('blur',()=>{spacePanning=false;$('canvasStage').classList.remove('space-pan')});
  canvas.addEventListener('pointermove',e=>{
    const p=point(e);
    if(nodeDrag&&e.pointerId===nodeDrag.pointerId){
      const {object,ringIndex,pointIndex,handleKey}=nodeDrag,rings=polygonRings(object),vertex=rings[ringIndex]?.[pointIndex];
      if(vertex){
        if(handleKey){
          const nextHandle={x:p.x-vertex.x,y:p.y-vertex.y},previous=vertex[handleKey];
          if(previous.x!==nextHandle.x||previous.y!==nextHandle.y){
            if(!nodeDrag.changed){snapshot();nodeDrag.changed=true}
            vertex[handleKey]=nextHandle;
            if(!e.altKey)vertex[handleKey==='inHandle'?'outHandle':'inHandle']={x:-nextHandle.x,y:-nextHandle.y}
          }
        }else if(vertex.x!==p.x||vertex.y!==p.y){
          if(!nodeDrag.changed){snapshot();nodeDrag.changed=true}
          vertex.x=p.x;vertex.y=p.y
        }
        if(nodeDrag.changed){
          storePolygonRings(object,rings);
          nodeEditIndex=polygonNodeRefs(object).findIndex(ref=>ref.ringIndex===ringIndex&&ref.pointIndex===pointIndex);
          scheduleRender()
        }
      }
      return
    }
    if(cloneStampStroke&&e.pointerId===cloneStampStroke.pointerId){
      const local=imageLocalPoint(cloneStampStroke.object,p);
      if(local){
        const previous=cloneStampStroke.points[cloneStampStroke.points.length-1];
        if(Math.hypot(local.x-previous.x,local.y-previous.y)>=1){
          if(cloneStampStroke.points.length<8192){cloneStampStroke.points.push(local);cloneStampStroke.worldPoints.push(p)}
          else{cloneStampStroke.points[cloneStampStroke.points.length-1]=local;cloneStampStroke.worldPoints[cloneStampStroke.worldPoints.length-1]=p}
        }
      }
      scheduleRender();return
    }
    if(blurStroke){
      const previous=blurStroke.points[blurStroke.points.length-1];
      if(Math.hypot(p.x-previous.x,p.y-previous.y)>=2)blurStroke.points.push(p);
      scheduleRender();return
    }
    if(transformState){
      const t=transformState,o=t.object,original=t.original,b=t.bounds,resizePoint=snapPoint(p);
      if(t.handle==='rotate'){
        const angle=Math.atan2(p.y-t.center.y,p.x-t.center.x),delta=Math.atan2(Math.sin(angle-t.pointerAngle),Math.cos(angle-t.pointerAngle))*180/Math.PI;
        o.rotation=(t.startRotation+delta+360)%360;
      }else{
        let left=b.x,right=b.x+b.w,top=b.y,bottom=b.y+b.h;
        if(t.handle.includes('w'))left=resizePoint.x;
        if(t.handle.includes('e'))right=resizePoint.x;
        if(t.handle.includes('n'))top=resizePoint.y;
        if(t.handle.includes('s'))bottom=resizePoint.y;
        if(e.shiftKey){const sw=Math.abs(right-left),sh=Math.abs(bottom-top),side=Math.max(sw,sh);if(t.handle.includes('w'))left=right-side;else right=left+side;if(t.handle.includes('n'))top=bottom-side;else bottom=top+side}
        left=Math.min(left,right);right=Math.max(left,right);top=Math.min(top,bottom);bottom=Math.max(top,bottom);
        if(right-left<12)right=left+12;if(bottom-top<12)bottom=top+12;
        const newW=right-left,newH=bottom-top,sx=newW/Math.max(1,b.w),sy=newH/Math.max(1,b.h);
        if(original.type==='stroke'||original.type==='blur'||original.type==='eraser'){
          o.points=(original.points||[]).map(q=>({x:left+(q.x-b.x)*sx,y:top+(q.y-b.y)*sy,pressure:q.pressure}));
          o.width=(original.width||8)*Math.max(sx,sy);
        }else if(original.type==='text'){
          o.x=left;o.y=top;o.textSize=Math.max(8,(original.textSize||36)*sy);o.x2=left+newW;o.y2=top+newH;
        }else if(original.type==='polygon'&&polygonRings(original).length){
          const transformPoint=point=>({x:left+(point.x-b.x)*sx,y:top+(point.y-b.y)*sy});
          storePolygonRings(o,polygonRings(original).map(ring=>ring.map(point=>transformPolygonNode(point,transformPoint))))
        }else{
          o.x=left;o.y=top;o.x2=right;o.y2=bottom;
        }
        if(original.blurEffects)o.blurEffects=original.blurEffects.map(effect=>({...effect,strokes:(effect.strokes||[]).map(points=>points.map(point=>({x:left+(point.x-b.x)*sx,y:top+(point.y-b.y)*sy})))}));
      }
      scheduleRender();return;
    }
    if(lassoSelection){
      if(lassoSelection.polygon){lassoSelection.cursor=p;scheduleRender();return}
      const previous=lassoSelection.points[lassoSelection.points.length-1];
      if(Math.hypot(p.x-previous.x,p.y-previous.y)>=2)lassoSelection.points.push(p);
      scheduleRender();return
    }
    if(quickSelection){
      const previous=quickSelection.points[quickSelection.points.length-1];
      if(Math.hypot(p.x-previous.x,p.y-previous.y)>=2)quickSelection.points.push(p);
      scheduleRender();return
    }
    if(smartSplitStroke){
      const previous=smartSplitStroke.points[smartSplitStroke.points.length-1];
      if(Math.hypot(p.x-previous.x,p.y-previous.y)>=2)smartSplitStroke.points.push(p);
      scheduleRender();return
    }
    if(marquee){marquee.end=p;scheduleRender();return}
    if(movingObject&&moveLast){
      let dx=p.x-moveLast.x,dy=p.y-moveLast.y;
      const selection=Array.isArray(movingObject)?movingObject:[movingObject];
      if(settings.grid_snap_enabled&&(dx||dy)){
        let left=Infinity,top=Infinity;
        for(const object of selection){const bounds=objectBounds(object);left=Math.min(left,bounds.x);top=Math.min(top,bounds.y)}
        const target=snapPoint({x:left+dx,y:top+dy});
        dx=target.x-left;dy=target.y-top
      }
      if(dx||dy){
        if(!movingDirty){snapshot();movingDirty=true}
        selection.forEach(object=>translateObjectGeometry(object,dx,dy))
      }
      moveLast=p;scheduleRender();return
    }
    if(!drawing||!preview)return;
    const drawPoint=snapPoint(p);
    if(preview.type==='stroke'){
      const pr=$('pressure').checked&&e.pointerType!=='mouse'?e.pressure:1,rawPrevious=preview.rawPoints?.[preview.rawPoints.length-1];
      if(rawPrevious&&Math.hypot(p.x-rawPrevious.x,p.y-rawPrevious.y)>=.5){
        const rawPoint={...p,pressure:pr};
        if(preview.rawPoints.length<8000)preview.rawPoints.push(rawPoint);
        else preview.rawPoints[preview.rawPoints.length-1]=rawPoint
      }
      if(e.shiftKey&&!preview.isEraser){
        const endpoint=constrainLineEndpoint(start,p);
        preview.points=[{...preview.points[0]},{...endpoint,pressure:pr}];
        preview.straightConstrained=true
      }else{
        preview.straightConstrained=false;
        const previous=preview.points[preview.points.length-1],liveSmooth=settings.curve_smoothing_enabled&&!['off','manual'].includes(settings.curve_smoothing)&&!settings.grid_snap_enabled,minDist=liveSmooth?Math.max(1.5,Math.min(4,(Number(settings.smoothing_jitter_threshold)||6)*.3)):0;
        if(Math.hypot(drawPoint.x-previous.x,drawPoint.y-previous.y)>minDist){
          if(liveSmooth&&preview.points.length>1){const alpha=.65;preview.points.push({x:previous.x+(drawPoint.x-previous.x)*alpha,y:previous.y+(drawPoint.y-previous.y)*alpha,pressure:pr})}
          else preview.points.push({...drawPoint,pressure:pr})
        }
      }
    }else{
      let dx=drawPoint.x-start.x,dy=drawPoint.y-start.y;
      if(e.shiftKey&&['rect','roundrect','ellipse','triangle','polygon','star'].includes(preview.type)){const side=Math.max(Math.abs(dx),Math.abs(dy));dx=Math.sign(dx||1)*side;dy=Math.sign(dy||1)*side}
      else if(e.shiftKey&&preview.type==='line'){
        const endpoint=constrainLineEndpoint(start,p);dx=endpoint.x-start.x;dy=endpoint.y-start.y
      }
      preview.x2=start.x+dx;preview.y2=start.y+dy
    }
    scheduleRender();
  });
  function finishNodeDrag(){
    if(!nodeDrag)return;
    const changed=nodeDrag.changed;nodeDrag=null;
    if(changed)finishChange();else render()
  }
  canvas.addEventListener('pointerup',e=>{
    if(cloneStampStroke&&e.pointerId===cloneStampStroke.pointerId){
      const stroke=cloneStampStroke;cloneStampStroke=null;
      const local=imageLocalPoint(stroke.object,point(e));
      if(local){
        const previous=stroke.points[stroke.points.length-1];
        if(Math.hypot(local.x-previous.x,local.y-previous.y)>=1&&stroke.points.length<8192){stroke.points.push(local);stroke.worldPoints.push(point(e))}
      }
      finishCloneStamp(stroke);return
    }
    if(nodeDrag&&e.pointerId===nodeDrag.pointerId){finishNodeDrag();return}
    if(blurStroke){
      const stroke=blurStroke;blurStroke=null;
      const radius=Math.max(1,Math.min(80,Number($('blurRadius').value)||8)),size=Math.max(1,Math.min(80,Number($('brushSize').value)||8));
      const pad=size/2+radius+8;
      const targets=currentObjects().filter(object=>{
        if(object.isEraser||object.type==='eraser'||object.generatedTween||object.locked||layers.find(layer=>layer.id===object.layer)?.locked)return false;
        const b=objectBounds(object);
        return stroke.points.some(pt=>pt.x>=b.x-pad&&pt.x<=b.x+b.w+pad&&pt.y>=b.y-pad&&pt.y<=b.y+b.h+pad)
      });
      if(!targets.length){render();return}
      snapshot();
      const blurType=['gaussian','motion','surface'].includes(settings.blur_type)?settings.blur_type:'gaussian';
      targets.forEach(target=>{
        target.blurEffects=Array.isArray(target.blurEffects)?target.blurEffects:[];
        target.blurEffects.push({radius,size,type:blurType,strokes:[stroke.points]});
        if(target.blurEffects.length>24)target.blurEffects.shift()
      });
      selectedIds=new Set(targets.map(t=>t.id));selectedId=targets[targets.length-1].id;markLearningComplete('Размыть объект');finishChange();return
    }
    if(quickSelection){finishQuickSelection();return}
    if(smartSplitStroke){finishSmartSplit();return}
    if(transformState){transformState=null;finishChange();return}
    if(lassoSelection){
      if(lassoSelection.polygon)return;
      finishFreeLassoSelection();return
    }
    if(marquee){
      const r=marquee,x1=Math.min(r.start.x,r.end.x),y1=Math.min(r.start.y,r.end.y),x2=Math.max(r.start.x,r.end.x),y2=Math.max(r.start.y,r.end.y),matches=[];
      if(x2-x1>3||y2-y1>3)currentObjects().filter(isSelectableObject).forEach(o=>{const b=objectBounds(o);if(b.x+b.w>=x1&&b.x<=x2&&b.y+b.h>=y1&&b.y<=y2)matches.push(o.id)});
      setSelectionOperation(matches,r.mode);marquee=null;materializeGeneratedSelection();render();return;
    }
    if(movingObject){movingObject=null;moveLast=null;if(movingDirty)finishChange();movingDirty=false;return}
    if(!drawing||!preview)return;drawing=false;
    const isStroke=preview.type==='stroke';
    if(isStroke&&!preview.isEraser&&(preview.straightConstrained||e.shiftKey)){
      if(e.shiftKey){
        const endpoint=constrainLineEndpoint(start,point(e)),lastPoint=preview.points[preview.points.length-1];
        preview.points=[{...preview.points[0]},{...endpoint,pressure:lastPoint.pressure??1}]
      }
      preview.straightConstrained=true
    }
    const straightStroke=isStroke&&!preview.isEraser&&preview.straightConstrained?preview:null;
    const diagonalStroke=!straightStroke&&isStroke&&!preview.isEraser?snapStraightDiagonalStroke(preview,preview.rawPoints):null;
    let committed=straightStroke||diagonalStroke||(isStroke&&!preview.isEraser?snapStrokeToGrid(smoothStroke(preview)):preview);
    if(committed.clipMaskCanvas){
      try{committed=rasterizeClippedStroke(committed)}
      catch(error){preview=null;render();notify(error.message||'Не удалось сохранить ограниченный мазок');return}
    }
    if(committed.rawPoints||committed.straightConstrained){committed={...committed};delete committed.rawPoints;delete committed.straightConstrained}
    preview=null;
    if(committed.isEraser){
      const eb=objectBounds(committed),pad=Math.max(4,(committed.width||8)/2);
      const hitsLayer=currentObjects().some(o=>o.layer===activeLayer&&!o.isEraser&&o.type!=='eraser'&&(()=>{const b=objectBounds(o);return !(b.x+b.w+pad<eb.x||b.x-pad>eb.x+eb.w||b.y+b.h+pad<eb.y||b.y-pad>eb.y+eb.h)})());
      if(!hitsLayer){render();return}
      snapshot();objects.push(committed);selectedIds.clear();selectedId=null;finishChange();return
    }
    snapshot();objects.push(committed);selectedIds=new Set([committed.id]);selectedId=committed.id;markLearningComplete(isStroke?'Выбрать инструмент':'Нарисовать фигуру');finishChange();
  });
  canvas.addEventListener('dblclick',event=>{
    if(lassoSelection?.polygon){event.preventDefault();finishPolygonLasso();return}
    const p=point(event),selected=selectionContents(currentSelection()).find(object=>object.type==='polygon'&&polygonRings(object).length);
    if(!selected){nodeEditObjectId=null;nodeEditIndex=-1;render();return}
    const refs=polygonNodeRefs(selected),tolerance=18*canvas.width/Math.max(1,canvas.getBoundingClientRect().width);
    let nearest=-1,nearestDistance=Infinity;
    refs.forEach((ref,index)=>{const distance=Math.hypot(ref.point.x-p.x,ref.point.y-p.y);if(distance<nearestDistance){nearest=index;nearestDistance=distance}});
    if(nodeEditObjectId===selected.id){
      if(nearestDistance<=tolerance){nodeEditIndex=nearest;render();return}
      const rings=polygonRings(selected);let closest=null,baseIndex=0;
      rings.forEach((ring,ringIndex)=>{
        const nearest=FloxVectorGeometry.closestPointOnRing(ring,p);
        if(nearest&&(!closest||nearest.distance<closest.distance))closest={...nearest,ringIndex,distance:Math.sqrt(nearest.distance),baseIndex};
        baseIndex+=ring.length
      });
      if(closest&&closest.distance<=tolerance){
        const split=FloxVectorGeometry.splitRingSegment(rings[closest.ringIndex],closest.index,closest.t);
        snapshot();rings[closest.ringIndex]=split.ring;storePolygonRings(selected,rings);
        nodeEditIndex=closest.baseIndex+split.index;finishChange();notify('Узел добавлен на контур');return
      }
      nodeEditObjectId=null;nodeEditIndex=-1;notify('Редактирование узлов завершено');render();return
    }
    if(nearestDistance<=tolerance){
      nodeEditObjectId=selected.id;nodeEditIndex=nearest;
      notify('Узлы: двойной щелчок по контуру добавляет точку; S сглаживает, C делает угол; Alt при перетаскивании касательной разрывает её симметрию; Delete удаляет узел');render()
    }
  });
  canvas.addEventListener('pointercancel',event=>{if(cloneStampStroke&&event.pointerId===cloneStampStroke.pointerId){cloneStampStroke=null;render();return}if(nodeDrag&&event.pointerId===nodeDrag.pointerId){finishNodeDrag();return}if(blurStroke){blurStroke=null;render()}if(quickSelection){quickSelection=null;render()}if(smartSplitStroke){smartSplitStroke=null;render()}if(lassoSelection?.polygon){lassoSelection=null;render()}});
  function finishChange(){
    clearRenderCaches();
    for(const layerId of new Set(objects.filter(object=>object.frame===currentFrame).map(object=>object.layer)))setBlankKeyframe(layerId,currentFrame,false);
    save();render();updateTimeline();renderLayers();syncEditorControls();
    if(apiReady&&currentProjectId&&currentProjectRole!=='viewer'){
      fetch('/api/multiplayer/changes/record',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        project_id:currentProjectId,revision:projectRevision+1,
        action:'project_update',payload:{frame:currentFrame,object_count:objects.length}
      })}).catch(error=>console.warn('Could not record collaboration change',error));
    }
  }
  function currentSelection(){const ids=selectedIds.size?selectedIds:new Set(selectedId?[selectedId]:[]);return objects.filter(object=>ids.has(object.id))}
  function selectionContents(selection=currentSelection()){
    return selection.flatMap(object=>object.type==='group'?(Array.isArray(object.children)?object.children.flatMap(child=>selectionContents([child])):[]):[object])
  }
  function groupSelectionError(selection=currentSelection()){
    if(selection.length<2)return 'Выберите минимум два объекта для группировки';
    const frame=selection[0].frame,layer=selection[0].layer;
    if(selection.some(object=>object.frame!==frame||object.frame!==currentFrame))return 'Для группировки выберите объекты одного текущего кадра';
    if(selection.some(object=>object.layer!==layer))return 'Для группировки выберите объекты одного слоя';
    if(selection.some(object=>object.locked)||layers.find(item=>item.id===layer)?.locked)return 'Разблокируйте выбранные объекты и слой';
    if(selection.some(objectContainsEraser))return 'Ластик нельзя включить в группу';
    return ''
  }
  function groupSelection(){
    const selection=currentSelection(),error=groupSelectionError(selection);
    if(error){notify(error);return}
    const ids=new Set(selection.map(object=>object.id)),maxIndex=Math.max(...selection.map(object=>objects.indexOf(object)));
    const insertIndex=objects.slice(0,maxIndex).filter(object=>!ids.has(object.id)).length;
    const bounds=selection.map(objectBounds),left=Math.min(...bounds.map(item=>item.x)),top=Math.min(...bounds.map(item=>item.y));
    const right=Math.max(...bounds.map(item=>item.x+item.w)),bottom=Math.max(...bounds.map(item=>item.y+item.h));
    const width=Math.max(1,right-left),height=Math.max(1,bottom-top),layer=selection[0].layer,frame=selection[0].frame;
    const children=selection.map(object=>JSON.parse(JSON.stringify(object)));
    children.forEach(child=>{translateObjectGeometry(child,-left,-top);setObjectLayerAndFrame(child,layer,frame)});
    const group={id:crypto.randomUUID(),type:'group',name:'Группа',x:left,y:top,x2:left+width,y2:top+height,baseWidth:width,baseHeight:height,children,opacity:100,rotation:0,fillEnabled:false,strokeEnabled:false,width:0,layer,frame};
    snapshot();objects=objects.filter(object=>!ids.has(object.id));objects.splice(insertIndex,0,group);
    selectedIds=new Set([group.id]);selectedId=group.id;finishChange();notify(`Сгруппировано объектов: ${children.length}`)
  }
  function rotatePointAround(point,center,radians){
    const dx=point.x-center.x,dy=point.y-center.y,cos=Math.cos(radians),sin=Math.sin(radians);
    return {x:center.x+dx*cos-dy*sin,y:center.y+dx*sin+dy*cos}
  }
  function transformGroupedChild(object,group){
    const groupBounds=objectBounds(group),baseWidth=Math.max(1,Number(group.baseWidth)||groupBounds.w||1),baseHeight=Math.max(1,Number(group.baseHeight)||groupBounds.h||1);
    const scaleX=groupBounds.w/baseWidth,scaleY=groupBounds.h/baseHeight,angle=(Number(group.rotation)||0)*Math.PI/180;
    const groupCenter={x:groupBounds.x+groupBounds.w/2,y:groupBounds.y+groupBounds.h/2},localBounds=objectBounds(object);
    const localCenter={x:localBounds.x+localBounds.w/2,y:localBounds.y+localBounds.h/2},objectAngle=(Number(object.rotation)||0)*Math.PI/180;
    const scaledCenter={x:groupBounds.x+localCenter.x*scaleX,y:groupBounds.y+localCenter.y*scaleY};
    const worldCenter=rotatePointAround(scaledCenter,groupCenter,angle);
    const transformPoint=point=>{
      const objectLocal=rotatePointAround(point,localCenter,objectAngle);
      const scaled={x:groupBounds.x+objectLocal.x*scaleX,y:groupBounds.y+objectLocal.y*scaleY};
      return rotatePointAround(scaled,groupCenter,angle)
    };
    if(object.type==='line'){
      const start=transformPoint({x:object.x,y:object.y}),end=transformPoint({x:object.x2,y:object.y2});
      object.x=start.x;object.y=start.y;object.x2=end.x;object.y2=end.y;object.rotation=0
    }else if(object.type==='polygon'&&polygonRings(object).length){
      storePolygonRings(object,polygonRings(object).map(ring=>ring.map(point=>transformPolygonNode(point,transformPoint))));
      object.width=(Number(object.width)||0)*Math.sqrt(Math.abs(scaleX*scaleY));object.rotation=0
    }else if(['stroke','blur','eraser'].includes(object.type)){
      object.points=(object.points||[]).map(transformPoint);
      object.width=(Number(object.width)||8)*Math.sqrt(Math.abs(scaleX*scaleY));object.rotation=0
    }else{
      const width=localBounds.w*scaleX,height=localBounds.h*scaleY;
      if(object.type==='text'){
        object.x=worldCenter.x-width/2;object.y=worldCenter.y-height/2;
        object.textSize=Math.max(8,(Number(object.textSize)||36)*scaleY);
        object.textScaleX=Math.max(.01,(Number(object.textScaleX)||1)*scaleX/scaleY)
      }else{
        object.x=worldCenter.x-width/2;object.y=worldCenter.y-height/2;
        object.x2=worldCenter.x+width/2;object.y2=worldCenter.y+height/2
      }
      if(object.type==='roundrect'&&Number.isFinite(Number(object.cornerRadius)))object.cornerRadius*=Math.sqrt(Math.abs(scaleX*scaleY));
      object.width=(Number(object.width)||0)*Math.sqrt(Math.abs(scaleX*scaleY));
      object.rotation=((Number(object.rotation)||0)+(Number(group.rotation)||0)+360)%360
    }
    object.blurEffects?.forEach(effect=>effect.strokes?.forEach(points=>points.forEach((point,index)=>{points[index]=transformPoint(point)})));
    setObjectLayerAndFrame(object,group.layer,group.frame);
    const inheritedEffects=Array.isArray(group.blurEffects)?group.blurEffects:[];
    if(inheritedEffects.length)object.blurEffects=[...(object.blurEffects||[]),...JSON.parse(JSON.stringify(inheritedEffects))];
    if(group.filter&&!object.filter)object.filter=group.filter;
    if(group.shadowEnabled===true){object.shadowEnabled=true;object.shadowColor=group.shadowColor||object.shadowColor}
    object.opacity=(Number(object.opacity??100)||0)*(Number(group.opacity??100)||0)/100;
    return object
  }
  function ungroupSelection(){
    const selection=currentSelection(),group=selection.length===1&&selection[0].type==='group'?selection[0]:null;
    if(!group){notify('Выберите одну группу для разгруппировки');return}
    if(group.locked||layers.find(layer=>layer.id===group.layer)?.locked){notify('Разблокируйте группу и её слой');return}
    const children=(Array.isArray(group.children)?group.children:[]).map(child=>transformGroupedChild(JSON.parse(JSON.stringify(child)),group));
    if(!children.length){notify('В группе нет объектов');return}
    const index=objects.indexOf(group);
    snapshot();objects.splice(index,1,...children);selectedIds=new Set(children.map(object=>object.id));selectedId=children[0].id;
    finishChange();notify(`Разгруппировано объектов: ${children.length}`)
  }
  function materializeGeneratedSelection(){
    const generated=currentObjects().filter(object=>selectedIds.has(object.id)&&object.generatedTween&&!layers.find(layer=>layer.id===object.layer)?.locked);
    if(!generated.length)return;
    snapshot();
    for(const object of generated){
      const key={...JSON.parse(JSON.stringify(object)),id:crypto.randomUUID(),generatedTween:undefined};
      objects.push(key);selectedIds.delete(object.id);selectedIds.add(key.id);
      if(selectedId===object.id)selectedId=key.id
    }
    finishChange()
  }
  function isSelectableObject(object){
    if(object.locked)return false;
    const layer=layers.find(item=>item.id===object.layer);
    return !layer||(layer.visible!==false&&!layer.locked)
  }
  function setSelectionOperation(ids,mode){
    const matches=new Set(ids);
    if(mode==='replace')selectedIds=matches;
    else if(mode==='add')matches.forEach(id=>selectedIds.add(id));
    else if(mode==='subtract')matches.forEach(id=>selectedIds.delete(id));
    else if(mode==='toggle')matches.forEach(id=>selectedIds.has(id)?selectedIds.delete(id):selectedIds.add(id));
    selectedId=selectedIds.has(selectedId)?selectedId:(selectedIds.size?[...selectedIds].pop():null)
  }
  function selectionOperationForEvent(event){
    if(event.altKey)return 'subtract';
    if(event.ctrlKey||event.metaKey)return 'toggle';
    if(event.shiftKey)return 'add';
    return selectionMode
  }
  function setSelectionMode(mode){
    if(!['replace','add','subtract'].includes(mode))return;
    selectionMode=mode;
    document.querySelectorAll('[data-selection-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.selectionMode===mode)));
    notify(`Режим выделения: ${{replace:'заменить',add:'добавить',subtract:'вычесть'}[mode]}`)
  }
  function selectAll(){selectedIds=new Set(currentObjects().filter(isSelectableObject).map(object=>object.id));selectedId=selectedIds.values().next().value||null;materializeGeneratedSelection();render()}
  function invertSelection(){
    const selectable=currentObjects().filter(isSelectableObject);
    const previous=new Set(selectedIds);
    selectedIds=new Set(selectable.filter(object=>!previous.has(object.id)).map(object=>object.id));
    selectedId=selectedIds.values().next().value||null;
    materializeGeneratedSelection();render();notify(`Выделение инвертировано: ${selectedIds.size} объект(а)`)
  }
  function clearSelection(){selectedIds.clear();selectedId=null;render()}
  function deleteSelection(){const selection=currentSelection();if(!selection.length)return;const ids=new Set(selection.map(object=>object.id));snapshot();objects=objects.filter(object=>!ids.has(object.id));selectedIds.clear();selectedId=null;finishChange()}
  function cloneSelection(offset=18){const selection=currentSelection();if(!selection.length)return;const clones=selection.map(object=>{const clone=refreshObjectIds(JSON.parse(JSON.stringify(object)));setObjectLayerAndFrame(clone,activeLayer,currentFrame);translateObjectGeometry(clone,offset,offset);return clone});snapshot();objects.push(...clones);selectedIds=new Set(clones.map(object=>object.id));selectedId=clones[0].id;finishChange()}
  function copySelection(cut=false){const selection=currentSelection();if(!selection.length){notify('Сначала выделите объект');return}clipboard=JSON.parse(JSON.stringify(selection));try{localStorage.setItem('floxzert-clipboard',JSON.stringify(clipboard))}catch(error){console.warn('Could not cache clipboard',error)}if(cut)deleteSelection();else notify(`${clipboard.length} объект(а) скопировано`)}
  function pasteSelection(){if(!clipboard.length){try{clipboard=JSON.parse(localStorage.getItem('floxzert-clipboard')||'[]')}catch(error){console.warn('Could not read cached clipboard',error);clipboard=[]}}if(!clipboard.length){notify('Буфер FloxZert пуст');return}const clones=clipboard.map(object=>{const clone=refreshObjectIds(JSON.parse(JSON.stringify(object)));setObjectLayerAndFrame(clone,activeLayer,currentFrame);translateObjectGeometry(clone,18,18);return clone});snapshot();objects.push(...clones);selectedIds=new Set(clones.map(object=>object.id));selectedId=clones[0].id;finishChange()}
  function moveSelectionInStack(direction){
    const selection=currentSelection();
    if(!selection.length){notify('Сначала выделите объект');return}
    snapshot();
    const ids=new Set(selection.map(object=>object.id));
    const selected=objects.filter(object=>ids.has(object.id));
    if(direction==='front'){objects=objects.filter(object=>!ids.has(object.id));objects.push(...selected)}
    else if(direction==='back'){objects=objects.filter(object=>!ids.has(object.id));objects.unshift(...selected)}
    else if(direction==='forward'){for(let i=objects.length-2;i>=0;i--)if(ids.has(objects[i].id)&&!ids.has(objects[i+1].id))[objects[i],objects[i+1]]=[objects[i+1],objects[i]]}
    else if(direction==='backward'){for(let i=1;i<objects.length;i++)if(ids.has(objects[i].id)&&!ids.has(objects[i-1].id))[objects[i],objects[i-1]]=[objects[i-1],objects[i]]}
    finishChange();
  }
  function isFillableObject(object){return ['rect','roundrect','ellipse','triangle','polygon','star','text'].includes(object.type)}
  function editableSelection(selection=currentSelection()){return selection.filter(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked)}
  function syncSelectionFillControls(){
    const selection=selectionContents(currentSelection()).filter(isFillableObject),states=selection.length?selection.map(object=>object.fillEnabled!==false):[settings.default_fill_enabled!==false],enabled=states.some(Boolean),mixed=states.some(state=>state!==states[0]);
    ['fillEnabled','panelFill'].forEach(id=>{$(id).checked=enabled;$(id).indeterminate=mixed})
  }
  function setSelectionFillEnabled(enabled){
    const selection=currentSelection();
    if(!selection.length){settings.default_fill_enabled=enabled;$('fillEnabled').checked=enabled;$('panelFill').checked=enabled;save();return}
    const fillable=selectionContents(selection).filter(isFillableObject),editable=editableSelection(fillable);
    if(!fillable.length){notify('Выберите фигуру с заливкой');syncSelectionFillControls();return}
    if(!editable.length){notify('Заливка заблокирована на выбранном слое');syncSelectionFillControls();return}
    snapshot();editable.forEach(object=>object.fillEnabled=enabled);finishChange();
    if(editable.length<fillable.length)notify('Часть фигур пропущена: слой или объект заблокирован')
  }
  function toggleSelectionFill(){
    const selection=currentSelection();
    if(!selection.length){setSelectionFillEnabled(!settings.default_fill_enabled);return}
    const fillable=selectionContents(selection).filter(isFillableObject);
    if(!fillable.length){notify('Выберите фигуру с заливкой');return}
    setSelectionFillEnabled(fillable.some(object=>object.fillEnabled===false))
  }
  function setSelectionStrokeEnabled(enabled){
    const selection=selectionContents(currentSelection()),editable=editableSelection(selection);
    if(!selection.length){notify('Сначала выделите объект');return}
    if(!editable.length){notify('Обводка заблокирована на выбранном слое');return}
    snapshot();editable.forEach(object=>{object.strokeEnabled=enabled;if(enabled&&!(object.width>0))object.width=Number($('strokeWidth').value)});finishChange();
    if(editable.length<selection.length)notify('Часть объектов пропущена: слой или объект заблокирован')
  }
  function toggleSelectionStroke(){
    const selection=selectionContents(currentSelection());
    if(!selection.length){notify('Сначала выделите объект');return}
    setSelectionStrokeEnabled(selection.some(object=>object.strokeEnabled===false))
  }
  function removeSelectionFill(){
    const selection=currentSelection(),fillable=selectionContents(selection).filter(isFillableObject),editable=editableSelection(fillable);
    if(!selection.length){notify('Сначала выделите объект');return}
    if(!fillable.length){notify('У выбранного элемента нет заливки');return}
    if(!editable.length){notify('Заливка заблокирована на выбранном слое');return}
    snapshot();editable.forEach(object=>{object.fillEnabled=false;delete object.fillGradient});finishChange();
    if(editable.length<fillable.length)notify('Часть фигур пропущена: слой или объект заблокирован')
  }
  function removeSelectionStroke(){
    const selection=selectionContents(currentSelection()),editable=editableSelection(selection);
    if(!selection.length){notify('Сначала выделите объект');return}
    if(!editable.length){notify('Обводка заблокирована на выбранном слое');return}
    snapshot();editable.forEach(object=>{object.strokeEnabled=false;object.width=0});finishChange();
    if(editable.length<selection.length)notify('Часть объектов пропущена: слой или объект заблокирован')
  }
  function toggleSelectionLock(){
    const selection=currentSelection();
    if(!selection.length){notify('Сначала выделите объект');return}
    snapshot();
    const lock=selection.some(object=>object.locked!==true);
    selection.forEach(object=>object.locked=lock);
    finishChange();notify(lock?'Объект заблокирован':'Объект разблокирован');
  }
  function hideCanvasContextMenu(){const menu=$('canvasContextMenu');if(menu)menu.classList.add('hidden')}
  function showCanvasContextMenu(clientX,clientY,onObject){
    const menu=$('canvasContextMenu');
    const selection=currentSelection(),groupButton=menu.querySelector('[data-context-action="group"]'),ungroupButton=menu.querySelector('[data-context-action="ungroup"]');
    const groupError=groupSelectionError(selection),selectedGroup=selection.length===1&&selection[0].type==='group';
    groupButton.disabled=Boolean(groupError);groupButton.title=groupError||'Собрать выделенные объекты в одну группу';
    ungroupButton.disabled=!selectedGroup||Boolean(selectedGroup&&(selection[0].locked||layers.find(layer=>layer.id===selection[0].layer)?.locked));
    ungroupButton.title=selectedGroup?'Вернуть объекты из группы на холст':'Выберите одну группу';
    menu.classList.remove('hidden');
    menu.classList.toggle('context-on-object',onObject);
    menu.classList.toggle('context-on-empty',!onObject);
    const pad=8,maxLeft=window.innerWidth-menu.offsetWidth-pad,maxTop=window.innerHeight-menu.offsetHeight-pad;
    menu.style.left=`${Math.max(pad,Math.min(clientX,maxLeft))}px`;
    menu.style.top=`${Math.max(pad,Math.min(clientY,maxTop))}px`;
  }
  canvas.addEventListener('contextmenu',event=>{
    event.preventDefault();
    const p=point(event);
    const found=[...currentObjects()].reverse().find(object=>hit(p,object));
    if(found){
      if(!selectedIds.has(found.id)){
        selectedIds.clear();selectedIds.add(found.id);selectedId=found.id;activeLayer=found.layer;renderLayers();
      }
    }else{
      if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey){selectedIds.clear();selectedId=null}
    }
    render();showCanvasContextMenu(event.clientX,event.clientY,Boolean(found));
  });
  $('canvasContextMenu').addEventListener('click',event=>{
    const button=event.target.closest('[data-context-action]');
    if(!button)return;
    const action=button.dataset.contextAction;
    hideCanvasContextMenu();
    if(action==='copy')copySelection();
    else if(action==='cut')copySelection(true);
    else if(action==='paste')pasteSelection();
    else if(action==='duplicate')cloneSelection();
    else if(action==='group')groupSelection();
    else if(action==='ungroup')ungroupSelection();
    else if(action==='delete')deleteSelection();
    else if(action==='select-all')selectAll();
    else if(action==='motion-tween')$('createMotionTween').click();
    else if(action==='keyframe')$('addLayerKeyframe').click();
    else if(action==='blank-keyframe')$('addBlankKeyframe').click();
    else if(action==='front')moveSelectionInStack('front');
    else if(action==='forward')moveSelectionInStack('forward');
    else if(action==='backward')moveSelectionInStack('backward');
    else if(action==='back')moveSelectionInStack('back');
    else if(action==='toggle-fill')toggleSelectionFill();
    else if(action==='remove-fill')removeSelectionFill();
    else if(action==='toggle-stroke')toggleSelectionStroke();
    else if(action==='remove-stroke')removeSelectionStroke();
    else if(action==='lock')toggleSelectionLock();
    else if(action==='toolbox'){
      if(!$('openSocial'))return;
      $('openSocial').click();
      $('addToolboxFromSelection').click();
    }
  });
  document.addEventListener('pointerdown',event=>{
    if(!$('canvasContextMenu').classList.contains('hidden')&&!event.target.closest('#canvasContextMenu'))hideCanvasContextMenu();
  });
  document.addEventListener('keydown',event=>{
    if(nodeEditObjectId&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&/^[sc]$/i.test(event.key)&&!/INPUT|TEXTAREA|SELECT/.test(event.target?.tagName||'')){
      const object=objects.find(item=>item.id===nodeEditObjectId),reference=object&&polygonNodeRefs(object)[nodeEditIndex];
      if(reference){
        event.preventDefault();event.stopImmediatePropagation();
        const rings=polygonRings(object),smooth=event.key.toLowerCase()==='s';
        rings[reference.ringIndex]=FloxVectorGeometry.setSmoothNode(rings[reference.ringIndex],reference.pointIndex,smooth);
        snapshot();storePolygonRings(object,rings);finishChange();
        notify(smooth?'Узел сглажен: перетаскивайте касательные; Alt разрывает симметрию':'Узел сделан угловым');return
      }
    }
    if(event.key==='Delete'&&nodeEditObjectId&&nodeEditIndex>=0&&!/INPUT|TEXTAREA|SELECT/.test(event.target?.tagName||'')){
      const object=objects.find(item=>item.id===nodeEditObjectId),reference=object&&polygonNodeRefs(object)[nodeEditIndex];
      if(reference){
        event.preventDefault();event.stopImmediatePropagation();
        const rings=polygonRings(object),ring=rings[reference.ringIndex];
        if(ring.length<=3){notify('В контуре должны остаться минимум 3 узла');return}
        snapshot();ring.splice(reference.pointIndex,1);storePolygonRings(object,rings);
        nodeEditIndex=Math.min(nodeEditIndex,polygonNodeRefs(object).length-1);finishChange()
      }
      return
    }
    if(event.key==='Escape')hideCanvasContextMenu();
  });
  function executeShortcut(id){if(id==='tool-pressure'){setTool('brush');$('pressure').checked=!$('pressure').checked;return}const toolId=id.startsWith('tool-')?id.slice(5):null;if(toolId){setTool(toolId);return}
    switch(id){
      case'save':flushSave().then(()=>notify('Проект сохранён')).catch(error=>{notify('Не удалось сохранить проект');console.error(error)});break;
      case'saveAs':$('downloadProject').click();break;
      case'open':$('imageImport').click();break;
      case'newProject':$('projectSwitcher').click();break;
      case'undo':$('undoButton').click();break;
      case'redo':$('redoButton').click();break;
      case'copy':copySelection();break;
      case'cut':copySelection(true);break;
      case'paste':pasteSelection();break;
      case'duplicate':cloneSelection();break;
      case'delete':deleteSelection();break;
      case'selectAll':selectAll();break;
      case'deselect':clearSelection();break;
      case'selectionInvert':invertSelection();break;
      case'selectionModeReplace':setSelectionMode('replace');break;
      case'selectionModeAdd':setSelectionMode('add');break;
      case'selectionModeSubtract':setSelectionMode('subtract');break;
      case'commandPalette':openCommandPalette();break;
      case'settings':$('settingsButton').click();break;
      case'help':showShortcutHelp();break;
      case'zoom-fit':$('fitCanvas').click();break;
      case'zoom-actual':zoom=1;panOffset={x:0,y:0};$('canvasWrap').style.transformOrigin='center';applyZoom();break;
      case'zoom-in':$('zoomIn').click();break;
      case'zoom-out':$('zoomOut').click();break;
      case'grid-toggle':$('gridToggle').click();break;
      case'addFrame':$('addFrame').click();break;
      case'copyFrame':$('copyFrame').click();break;
      case'prevFrame':$('prevFrame').click();break;
      case'nextFrame':$('nextFrame').click();break;
      case'firstFrame':$('firstFrame').click();break;
      case'lastFrame':$('lastFrame').click();break;
      case'addKeyframe':$('addLayerKeyframe').click();break;
      case'addBlankKeyframe':$('addBlankKeyframe').click();break;
      case'clearLayerFrame':$('clearLayerFrame').click();break;
      case'clearCanvasFrame':$('clearCanvasFrame').click();break;
      case'frameMarker':$('addFrameMarker').click();break;
      case'toggleLoop':$('loopEnabled').click();break;
      case'play':$('playButton').click();break;
      case'onion':$('onionButton').click();break;
      case'addLayer':$('addLayer').click();break;
      case'toggleLayerLock':{const lock=$('layerList').querySelector('.layer-item.selected .layer-lock');if(lock)lock.click();else notify('Сначала выберите слой');break}
      case'rotateLeft':$('rotateLeft').click();break;
      case'rotateRight':$('rotateRight').click();break;
      case'toggleFill':toggleSelectionFill();break;
      case'toggleStroke':toggleSelectionStroke();break;
      case'fill':toggleSelectionFill();break;
      case'removeFill':removeSelectionFill();break;
      case'removeStroke':removeSelectionStroke();break;
      case'curveSmoothingToggle':setCurveSmoothingEnabled(!settings.curve_smoothing_enabled);break;
      case'straightenSelectedStrokes':$('straightenButton').click();break;
      default:if(id.startsWith('opacity-')){const opacity=Number(id.slice(8)),selection=currentSelection();if(selection.length){snapshot();selection.forEach(object=>object.opacity=opacity);finishChange()}$('objectOpacity').value=opacity;$('objectOpacityValue').textContent=`${opacity}%`;break}
    }
  }
  function getShortcutBindings(item){const custom=settings.shortcuts[item.id];if(Array.isArray(custom))return custom.filter(key=>typeof key==='string').slice(0,MAX_SHORTCUTS_PER_ACTION);return item.keys}
  function getTotalShortcutBindings(){
    return shortcutDefaults.reduce((total,item)=>total+getShortcutBindings(item).length,0)
  }
  function isShortcutEnabled(item){return SYSTEM_SHORTCUT_IDS.has(item.id)||settings.shortcut_enabled[item.id]!==false}
  function getActiveShortcutBindings(item){return isShortcutEnabled(item)?getShortcutBindings(item):[]}
  function getShortcutOptions(item){
    const saved=settings.shortcut_options[item.id]||{};
    return {mode:SHORTCUT_MODES.includes(saved.mode)?saved.mode:'press',context:SHORTCUT_CONTEXTS.includes(saved.context)?saved.context:'global'}
  }
  function shortcutContextsOverlap(first,second){return first==='global'||second==='global'||first===second}
  function getShortcutContext(target){
    if(!(target instanceof Element))return 'global';
    if(target.closest('#assistantPanel'))return 'assistant';
    if(target.closest('.timeline'))return 'timeline';
    if(target.closest('#canvasStage'))return 'canvas';
    return 'global';
  }
  function clearPendingShortcutStates(){
    for(const pending of pendingShortcutHolds.values())clearTimeout(pending.timer);
    pendingShortcutHolds.clear();lastShortcutPresses.clear();
  }
  function cancelPendingShortcuts(itemId){
    const prefix=`${itemId}\u0000`;
    for(const [key,pending] of pendingShortcutHolds){if(key.startsWith(prefix)){clearTimeout(pending.timer);pendingShortcutHolds.delete(key)}}
    for(const key of lastShortcutPresses.keys())if(key.startsWith(prefix))lastShortcutPresses.delete(key);
  }
  function setShortcutOptions(item,property,value){
    const current=getShortcutOptions(item),next={...current,[property]:value};
    if(!SHORTCUT_MODES.includes(next.mode)||!SHORTCUT_CONTEXTS.includes(next.context))return;
    if(property==='context'&&isShortcutEnabled(item)){
      for(const binding of getShortcutBindings(item)){
        const conflict=shortcutDefaults.find(candidate=>candidate.id!==item.id&&isShortcutEnabled(candidate)&&shortcutContextsOverlap(next.context,getShortcutOptions(candidate).context)&&getShortcutBindings(candidate).includes(binding));
        if(conflict){notify(`Контекст конфликтует с действием «${conflict.title}» на сочетании ${binding}`);renderShortcutList();return}
      }
    }
    settings.shortcut_options[item.id]=next;
    cancelPendingShortcuts(item.id);save();
  }
  function setShortcutEnabled(item,enabled){
    if(SYSTEM_SHORTCUT_IDS.has(item.id))return;
    if(enabled){
      for(const binding of getShortcutBindings(item)){
        const context=getShortcutOptions(item).context;
        const conflict=shortcutDefaults.find(candidate=>candidate.id!==item.id&&isShortcutEnabled(candidate)&&shortcutContextsOverlap(context,getShortcutOptions(candidate).context)&&getShortcutBindings(candidate).includes(binding));
        if(conflict){notify(`Нельзя включить «${item.title}»: сочетание ${binding} уже используется действием «${conflict.title}»`);return}
      }
    }
    if(!enabled)cancelPendingShortcuts(item.id);
    settings.shortcut_enabled[item.id]=Boolean(enabled);save();renderShortcutList();
  }
  function enableAvailableShortcuts(){
    settings.shortcut_enabled=Object.fromEntries(shortcutDefaults.map(item=>[item.id,false]));
    let enabledCount=0;const conflicts=[];
    for(const item of shortcutDefaults){
      if(SYSTEM_SHORTCUT_IDS.has(item.id)){enabledCount++;continue}
      const context=getShortcutOptions(item).context;
      const conflict=shortcutDefaults.find(candidate=>candidate.id!==item.id&&isShortcutEnabled(candidate)&&shortcutContextsOverlap(context,getShortcutOptions(candidate).context)&&getShortcutBindings(candidate).some(binding=>getShortcutBindings(item).includes(binding)));
      if(conflict){conflicts.push(`${item.title} (${conflict.title})`);continue}
      settings.shortcut_enabled[item.id]=true;enabledCount++;
    }
    save();renderShortcutList();
    if(conflicts.length)notify(`Включено ${enabledCount} сочетаний; есть конфликты: ${conflicts.slice(0,3).join(', ')}${conflicts.length>3?' и другие':''}`);
    else notify('Все доступные горячие клавиши включены');
  }
  function removeShortcutBinding(item,index){
    const bindings=getShortcutBindings(item);
    if(SYSTEM_SHORTCUT_IDS.has(item.id)&&bindings.length<=1){
      notify('Системное действие нельзя полностью отключить');
      return;
    }
    const removed=bindings[index];settings.shortcuts[item.id]=bindings.filter((_,bindingIndex)=>bindingIndex!==index);if(settings.shortcut_options[item.id])delete settings.shortcut_options[item.id][removed];cancelPendingShortcuts(item.id);save();renderShortcutList();
  }
  function resetShortcut(item){
    delete settings.shortcuts[item.id];
    delete settings.shortcut_enabled[item.id];
    delete settings.shortcut_options[item.id];
    cancelPendingShortcuts(item.id);
    if(recordingShortcut?.id===item.id)recordingShortcut=null;
    save();renderShortcutList();
  }
  function renderShortcutList(){
    const list=$('shortcutList');if(!list)return;list.replaceChildren();
    const count=$('shortcutCount');if(count)count.textContent=`Назначено ${getTotalShortcutBindings()} из ${MAX_SHORTCUT_BINDINGS}`;
    const query=($('shortcutSearch')?.value||'').trim().toLowerCase();let category='';
    const recordingId=recordingShortcut&&recordingShortcut.id;
    for(const item of shortcutDefaults){
      const bindings=getShortcutBindings(item),enabled=isShortcutEnabled(item),system=SYSTEM_SHORTCUT_IDS.has(item.id),options=getShortcutOptions(item),searchable=`${item.title} ${item.category} ${bindings.join(' ')}`.toLowerCase();
      if(query&&!searchable.includes(query))continue;
      if(category!==item.category){category=item.category;const heading=document.createElement('div');heading.className='shortcut-group';heading.textContent=category;list.appendChild(heading)}
      const row=document.createElement('div');row.className=`shortcut-row${enabled?'':' shortcut-disabled'}`;
      const title=document.createElement('span');title.className='shortcut-description';title.textContent=SYSTEM_SHORTCUT_IDS.has(item.id)?`[SYSTEM] ${item.title}`:item.title;
      const titleCell=document.createElement('div');titleCell.className='shortcut-title-cell';titleCell.appendChild(title);
      const optionBar=document.createElement('span');optionBar.className='shortcut-options';
      const modeSelect=document.createElement('select');modeSelect.className='shortcut-option';modeSelect.setAttribute('aria-label',`Режим сочетаний для действия «${item.title}»`);
      for(const [value,label] of [['press','Нажатие'],['hold','Удержание'],['double','Двойное'],['long','Долгое']]){const option=document.createElement('option');option.value=value;option.textContent=label;modeSelect.appendChild(option)}
      modeSelect.value=options.mode;modeSelect.onchange=()=>{setShortcutOptions(item,'mode',modeSelect.value);reset.disabled=false};
      const contextSelect=document.createElement('select');contextSelect.className='shortcut-option';contextSelect.setAttribute('aria-label',`Контекст сочетаний для действия «${item.title}»`);
      for(const [value,label] of [['global','Везде'],['canvas','Холст'],['timeline','Таймлайн'],['assistant','ИИ']]){const option=document.createElement('option');option.value=value;option.textContent=label;contextSelect.appendChild(option)}
      contextSelect.value=options.context;contextSelect.onchange=()=>{setShortcutOptions(item,'context',contextSelect.value);reset.disabled=false};
      optionBar.append(modeSelect,contextSelect);titleCell.appendChild(optionBar);
      const toggle=document.createElement('button');toggle.type='button';toggle.className='shortcut-toggle';toggle.textContent=system?'SYSTEM':enabled?'Вкл':'Выкл';toggle.disabled=system;toggle.setAttribute('aria-pressed',String(enabled));toggle.setAttribute('aria-label',system?`Системное действие всегда включено: ${item.title}`:`${enabled?'Отключить':'Включить'} горячие клавиши для действия «${item.title}»`);toggle.title=system?'Системные действия всегда включены':enabled?'Отключить сочетания этого действия':'Включить сочетания этого действия';if(!system)toggle.onclick=()=>setShortcutEnabled(item,!enabled);
      const bindingList=document.createElement('span');bindingList.className='shortcut-bindings';
      if(recordingId===item.id){const prompt=document.createElement('span');prompt.className='shortcut-binding recording';prompt.textContent='Нажмите клавиши…';bindingList.appendChild(prompt)}
      else if(bindings.length){
        bindings.forEach((binding,index)=>{const chip=document.createElement('span');chip.className='shortcut-chip';const text=document.createElement('span');text.className='shortcut-binding';text.textContent=binding;const remove=document.createElement('button');remove.type='button';remove.className='shortcut-remove';remove.textContent='×';const required=SYSTEM_SHORTCUT_IDS.has(item.id)&&bindings.length<=1;remove.disabled=required;remove.title=required?'Нельзя удалить последнее системное сочетание':'Удалить сочетание';remove.setAttribute('aria-label',`${required?'Обязательное системное сочетание':'Удалить сочетание'} ${binding} для действия «${item.title}»`);remove.onclick=()=>removeShortcutBinding(item,index);chip.append(text,remove);bindingList.appendChild(chip)})
      }else{const empty=document.createElement('span');empty.className='shortcut-empty';empty.textContent='Не назначено';bindingList.appendChild(empty)}
      const actions=document.createElement('span');actions.className='shortcut-actions';
      const add=document.createElement('button');add.type='button';add.className='shortcut-record';add.textContent=recordingId===item.id&&recordingShortcut.mode==='add'?'Отмена':'＋';add.title='Добавить сочетание';add.disabled=(bindings.length>=MAX_SHORTCUTS_PER_ACTION||getTotalShortcutBindings()>=MAX_SHORTCUT_BINDINGS)&&recordingId!==item.id;add.onclick=()=>{recordingShortcut=recordingId===item.id&&recordingShortcut.mode==='add'?null:{id:item.id,mode:'add'};renderShortcutList()};
      const replace=document.createElement('button');replace.type='button';replace.className='shortcut-record';replace.textContent=recordingId===item.id&&recordingShortcut.mode==='replace'?'Отмена':'Назначить';replace.onclick=()=>{recordingShortcut=recordingId===item.id&&recordingShortcut.mode==='replace'?null:{id:item.id,mode:'replace'};renderShortcutList()};
      const reset=document.createElement('button');reset.type='button';reset.className='shortcut-record';reset.textContent='Сброс';reset.title='Сбросить действие к стандартным сочетаниям';reset.setAttribute('aria-label',`Сбросить сочетания для действия «${item.title}»`);reset.disabled=!Object.prototype.hasOwnProperty.call(settings.shortcuts,item.id)&&!Object.prototype.hasOwnProperty.call(settings.shortcut_enabled,item.id)&&!Object.prototype.hasOwnProperty.call(settings.shortcut_options,item.id);reset.onclick=()=>resetShortcut(item);
      actions.append(add,replace,reset);row.append(titleCell,toggle,bindingList,actions);list.appendChild(row);
    }
    if(!list.children.length){const empty=document.createElement('div');empty.className='palette-empty';empty.textContent='Действий не найдено';list.appendChild(empty)}
  }
  function isValidShortcutBinding(binding){
    if(typeof binding!=='string'||binding.length>40)return false;
    const parts=binding.split('+'),key=parts.pop(),modifiers=parts;
    const canonicalModifiers=['Ctrl','Alt','Shift'].filter(modifier=>modifiers.includes(modifier));
    if(modifiers.length!==canonicalModifiers.length||modifiers.some((modifier,index)=>modifier!==canonicalModifiers[index]))return false;
    const namedKeys=new Set(['Space',',','.','Backspace','Delete','Enter','Escape','Home','End','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Tab','Insert','-','=','[',']',';',"'",'/',"\\",'`']);
    return /^[A-Z0-9]$/.test(key)||/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key)||namedKeys.has(key);
  }
  function isReservedShortcut(binding){return /^(Ctrl\+Alt\+Delete|Alt\+Tab|Alt\+F4|Ctrl\+Shift\+Escape|Ctrl\+W|Ctrl\+U)$/i.test(binding)}
  function validateShortcutProfile(profile){
    if(!profile||profile.format!=='floxzert-shortcut-profile'||![1,2,3].includes(profile.version)||!profile.shortcuts||typeof profile.shortcuts!=='object'||Array.isArray(profile.shortcuts))throw new Error('Файл не является профилем горячих клавиш FloxZert версии 1, 2 или 3');
    const knownIds=new Set(shortcutDefaults.map(item=>item.id)),imported={};
    const enabled=Object.fromEntries(shortcutDefaults.map(item=>[item.id,true]));
    const options=Object.fromEntries(shortcutDefaults.map(item=>[item.id,{mode:'press',context:'global'}]));
    if(profile.version>=2){
      if(!profile.enabled||typeof profile.enabled!=='object'||Array.isArray(profile.enabled))throw new Error('Профиль должен содержать состояния включения горячих клавиш');
      for(const [id,value] of Object.entries(profile.enabled)){
        if(!knownIds.has(id))throw new Error(`В профиле неизвестное действие: ${id}`);
        if(typeof value!=='boolean')throw new Error(`Некорректный статус горячих клавиш для действия ${id}`);
        if(SYSTEM_SHORTCUT_IDS.has(id)&&!value)throw new Error(`Системное действие ${id} нельзя отключить`);
        enabled[id]=value;
      }
    }
    if(profile.version>=3){
      if(!profile.options||typeof profile.options!=='object'||Array.isArray(profile.options))throw new Error('Профиль версии 3 должен содержать режимы и контексты сочетаний');
      for(const [id,value] of Object.entries(profile.options)){
        if(!knownIds.has(id))throw new Error(`В профиле неизвестное действие: ${id}`);
        if(!value||typeof value!=='object'||Array.isArray(value)||!SHORTCUT_MODES.includes(value.mode)||!SHORTCUT_CONTEXTS.includes(value.context))throw new Error(`Некорректный режим или контекст действия ${id}`);
        options[id]={mode:value.mode,context:value.context};
      }
    }
    for(const [id,bindings] of Object.entries(profile.shortcuts)){
      if(!knownIds.has(id))throw new Error(`В профиле неизвестное действие: ${id}`);
      if(!Array.isArray(bindings)||bindings.length>MAX_SHORTCUTS_PER_ACTION)throw new Error(`Для действия ${id} разрешено от 0 до ${MAX_SHORTCUTS_PER_ACTION} сочетаний`);
      if(SYSTEM_SHORTCUT_IDS.has(id)&&bindings.length===0)throw new Error(`Системное действие ${id} нельзя полностью отключить`);
      if(bindings.some(binding=>!isValidShortcutBinding(binding)))throw new Error(`Некорректное сочетание клавиш для действия ${id}`);
      if(new Set(bindings).size!==bindings.length)throw new Error(`В профиле повторяется сочетание для действия ${id}`);
      if(bindings.some(isReservedShortcut))throw new Error('Профиль содержит системное сочетание, которое нельзя назначить');
      imported[id]=bindings.slice();
    }
    const totalBindings=shortcutDefaults.reduce((total,item)=>total+(Object.prototype.hasOwnProperty.call(imported,item.id)?imported[item.id]:item.keys).length,0);
    if(totalBindings>MAX_SHORTCUT_BINDINGS)throw new Error(`В профиле не может быть больше ${MAX_SHORTCUT_BINDINGS} назначений`);
    const owners=new Map();
    for(const item of shortcutDefaults){
      const bindings=Object.prototype.hasOwnProperty.call(imported,item.id)?imported[item.id]:item.keys;
      if(!enabled[item.id])continue;
      for(const binding of bindings){
        const keyOwners=owners.get(binding)||[],conflict=keyOwners.find(owner=>shortcutContextsOverlap(owner.context,options[item.id].context));
        if(conflict)throw new Error(`Сочетание ${binding} конфликтует между действиями «${conflict.title}» и «${item.title}»`);
        keyOwners.push({title:item.title,context:options[item.id].context});owners.set(binding,keyOwners);
      }
    }
    return {shortcuts:imported,enabled,options};
  }
  function exportShortcutProfile(){
    const shortcuts=Object.fromEntries(shortcutDefaults.map(item=>[item.id,getShortcutBindings(item)]));
    const enabled=Object.fromEntries(shortcutDefaults.map(item=>[item.id,isShortcutEnabled(item)]));
    const options=Object.fromEntries(shortcutDefaults.map(item=>[item.id,getShortcutOptions(item)]));
    const profile={format:'floxzert-shortcut-profile',version:3,shortcuts,enabled,options};
    const blob=new Blob([JSON.stringify(profile,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='floxzert-shortcuts.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function importShortcutProfile(file){
    const reader=new FileReader();
    reader.onerror=()=>{notify('Не удалось прочитать профиль горячих клавиш');console.error('Shortcut profile read failed',reader.error);$('shortcutProfileFile').value=''};
    reader.onload=()=>{
      try{
        const profile=JSON.parse(reader.result),validated=validateShortcutProfile(profile);
        settings.shortcuts=validated.shortcuts;settings.shortcut_enabled=validated.enabled;settings.shortcut_options=validated.options;recordingShortcut=null;clearPendingShortcutStates();save();renderShortcutList();notify('Профиль горячих клавиш импортирован');
      }catch(error){notify(error.message);console.error('Shortcut profile import failed',error)}
      finally{$('shortcutProfileFile').value=''}
    };
    reader.readAsText(file);
  }
  function normalizeShortcut(event){const code=event.code;let key=event.key;if(/^Key[A-Z]$/.test(code))key=code.slice(3);else if(code==='Space')key='Space';else if(code==='Comma')key=',';else if(code==='Period')key='.';else if(/^Digit[0-9]$/.test(code))key=code.slice(5);else if(/^Numpad[0-9]$/.test(code))key=code.slice(6);else if(key.length===1)key=key.toUpperCase();const modifiers=[];if(event.ctrlKey||event.metaKey)modifiers.push('Ctrl');if(event.altKey)modifiers.push('Alt');if(event.shiftKey)modifiers.push('Shift');if(['Control','Alt','Shift','Meta'].includes(key))return '';return [...modifiers,key].join('+')}
  function isTextEntry(target){return target instanceof HTMLElement&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))}
  function runConfiguredShortcut(item,binding,event){
    const options=getShortcutOptions(item),eventContext=getShortcutContext(event.target),context=eventContext==='global'?activeShortcutContext:eventContext;
    if(options.context!=='global'&&options.context!==context)return false;
    const pendingKey=`${item.id}\u0000${binding}`;
    if(options.mode==='double'){
      const now=performance.now(),previous=lastShortcutPresses.get(pendingKey);
      if(previous!==undefined&&now-previous<=350){lastShortcutPresses.delete(pendingKey);executeShortcut(item.id)}
      else lastShortcutPresses.set(pendingKey,now);
    }else if(options.mode==='hold'||options.mode==='long'){
      if(!pendingShortcutHolds.has(pendingKey)){
        const timer=setTimeout(()=>{pendingShortcutHolds.delete(pendingKey);executeShortcut(item.id)},options.mode==='hold'?400:900);
        pendingShortcutHolds.set(pendingKey,{timer,code:event.code});
      }
    }else executeShortcut(item.id);
    event.preventDefault();return true;
  }
  function releaseHeldShortcut(event){
    for(const [key,pending] of pendingShortcutHolds){if(pending.code===event.code){clearTimeout(pending.timer);pendingShortcutHolds.delete(key)}}
  }
  function handleShortcutKey(event){if(recordingShortcut){
      if(event.key==='Escape'){recordingShortcut=null;renderShortcutList();event.preventDefault();return true}
      const {id,mode}=recordingShortcut,key=event.key==='Backspace'?'':normalizeShortcut(event),item=shortcutDefaults.find(candidate=>candidate.id===id);
      if(!key&&event.key!=='Backspace'){event.preventDefault();return true}
      if(event.key==='Backspace'&&mode==='add'){notify('Чтобы удалить отдельное сочетание, нажмите × рядом с ним');event.preventDefault();return true}
      if(event.key==='Backspace'&&mode==='replace'&&SYSTEM_SHORTCUT_IDS.has(id)){notify('Системное действие нельзя полностью отключить');event.preventDefault();return true}
      if(key&&isReservedShortcut(key)){notify(key==='Ctrl+U'?'Ctrl+U зарезервировано браузером для просмотра исходного кода':'Эту системную комбинацию переназначить нельзя');event.preventDefault();return true}
      const targetContext=getShortcutOptions(item).context;
      const conflict=key&&shortcutDefaults.find(candidate=>candidate.id!==id&&isShortcutEnabled(candidate)&&shortcutContextsOverlap(targetContext,getShortcutOptions(candidate).context)&&getShortcutBindings(candidate).includes(key));
      if(conflict){notify(`Сочетание уже назначено: ${conflict.title}`);event.preventDefault();return true}
      if(mode==='add'&&key){
        const bindings=getShortcutBindings(item);
        if(bindings.includes(key)){notify('Это сочетание уже назначено для действия');event.preventDefault();return true}
        if(bindings.length>=MAX_SHORTCUTS_PER_ACTION){notify(`Для одного действия можно назначить не более ${MAX_SHORTCUTS_PER_ACTION} сочетаний`);event.preventDefault();return true}
        if(getTotalShortcutBindings()>=MAX_SHORTCUT_BINDINGS){notify(`Достигнут общий лимит: ${MAX_SHORTCUT_BINDINGS} назначений`);event.preventDefault();return true}
        settings.shortcuts[id]=[...bindings,key];
      }else settings.shortcuts[id]=key?[key]:[];
      recordingShortcut=null;save();renderShortcutList();event.preventDefault();return true
    }
    if(event.repeat)return false;
    const paletteOpen=!$('paletteModal').classList.contains('hidden'),managerOpen=!$('managerModal').classList.contains('hidden'),settingsOpen=!$('settingsModal').classList.contains('hidden');
    if(event.key==='Escape'){if(lassoSelection?.polygon){lassoSelection=null;render();event.preventDefault();return true}if(smartSplitStroke){smartSplitStroke=null;render();event.preventDefault();return true}if(paletteOpen)$('paletteModal').classList.add('hidden');else if(managerOpen)$('managerModal').classList.add('hidden');else if(settingsOpen)$('settingsModal').classList.add('hidden');else $('assistantPanel').classList.add('hidden');return true}
    if(paletteOpen){if(event.key==='ArrowDown'||event.key==='ArrowUp'){movePaletteSelection(event.key==='ArrowDown'?1:-1);event.preventDefault();return true}if(event.key==='Enter'){activatePaletteSelection();event.preventDefault();return true}}
    if(isTextEntry(event.target))return false;
    if(managerOpen||settingsOpen)return false;
    if(event.ctrlKey&&event.key==='Enter'&&lassoSelection&&!lassoSelection.polygon){finishFreeLassoSelection();event.preventDefault();return true}
    if(lassoSelection?.polygon&&event.key==='Enter'){finishPolygonLasso();event.preventDefault();return true}
    const shortcut=normalizeShortcut(event);if(!shortcut)return false;
    for(const item of shortcutDefaults){if(getActiveShortcutBindings(item).includes(shortcut)&&runConfiguredShortcut(item,shortcut,event))return true}
    return false}
  function openCommandPalette(){paletteIndex=0;$('paletteModal').classList.remove('hidden');$('paletteSearch').value='';renderCommandPalette();$('paletteSearch').focus()}
  function renderCommandPalette(){const results=$('paletteResults');results.replaceChildren();const commands=shortcutDefaults.filter(item=>{const query=$('paletteSearch').value.toLowerCase();return !query||`${item.title} ${item.category}`.toLowerCase().includes(query)});if(!commands.length){const empty=document.createElement('div');empty.className='palette-empty';empty.textContent='Команды не найдены';results.appendChild(empty);return}paletteIndex=Math.max(0,Math.min(paletteIndex,commands.length-1));commands.forEach((item,index)=>{const button=document.createElement('button');button.type='button';button.className='palette-command'+(index===paletteIndex?' active':'');button.textContent=item.title;const categoryLabel=document.createElement('small');categoryLabel.textContent=item.category;button.appendChild(categoryLabel);button.onclick=()=>{ $('paletteModal').classList.add('hidden');executeShortcut(item.id)};results.appendChild(button)})}
  function movePaletteSelection(delta){const count=$('paletteResults').querySelectorAll('.palette-command').length;if(!count)return;paletteIndex=(paletteIndex+delta+count)%count;renderCommandPalette()}
  function activatePaletteSelection(){const button=$('paletteResults').querySelectorAll('.palette-command')[paletteIndex];button?.click()}
  function showShortcutHelp(){showManager('Рабочие сочетания клавиш');const body=$('managerBody');const text=document.createElement('p');text.className='manager-confirm';text.textContent='Сохранение: Ctrl+S · Отмена: Ctrl+Z · Повтор: Ctrl+Shift+Z или Ctrl+Y · Кисть: B · Волшебная палочка: W · Фигуры: R, O, L · Кадр: F5 · Воспроизведение: Space. Все сочетания можно найти и переназначить в Настройки → Горячие клавиши.';const button=document.createElement('button');button.type='button';button.className='wide-button';button.textContent='Открыть раскладку';button.onclick=()=>{$('managerModal').classList.add('hidden');$('settingsButton').click();document.querySelector('[data-settings-tab="shortcuts"]').click()};body.append(text,button)}
  function openTextEditor(position){showManager('Добавить текст');const form=document.createElement('form');form.className='manager-form';const input=document.createElement('input');input.name='text';input.maxLength=100000;input.required=true;input.placeholder='Введите текст';const submit=document.createElement('button');submit.type='submit';submit.textContent='Добавить';form.append(input,submit);form.onsubmit=event=>{event.preventDefault();snapshot();const object={id:crypto.randomUUID(),type:'text',x:position.x,y:position.y,text:input.value,stroke:strokeColor.value,fill:fillColor.value,fillEnabled:$('fillEnabled').checked,fillOpacity:settings.fill_opacity??100,fillGradient:$('fillEnabled').checked&&settings.fill_gradient_enabled?gradientForObject():undefined,fillPattern:$('fillEnabled').checked?patternForObject():null,strokeOpacity:settings.stroke_opacity??100,width:settings.shape_stroke_width,textSize:Number($('brushSize').value)*4,opacity:Number($('opacity').value),shadowEnabled:settings.shadow_enabled===true,shadowColor:settings.shadow_color,layer:activeLayer,frame:currentFrame};objects.push(object);selectedIds=new Set([object.id]);selectedId=object.id;$('managerModal').classList.add('hidden');finishChange()};$('managerBody').appendChild(form);input.focus()}
  $('undoButton').onclick=()=>{if(!history.length)return;redoStack.push(JSON.stringify({objects,frameStates,frameCount,currentFrame,layers,settings}));const s=JSON.parse(history.pop());objects=s.objects;frameStates=s.frameStates;frameCount=s.frameCount;currentFrame=s.currentFrame;layers=s.layers||layers;settings=s.settings||settings;syncTimelineControls();finishChange()};
  $('redoButton').onclick=()=>{if(!redoStack.length)return;history.push(JSON.stringify({objects,frameStates,frameCount,currentFrame,layers,settings}));const s=JSON.parse(redoStack.pop());objects=s.objects;frameStates=s.frameStates;frameCount=s.frameCount;currentFrame=s.currentFrame;layers=s.layers||layers;settings=s.settings||settings;syncTimelineControls();finishChange()};
  $('opacity').oninput=e=>{$('opacityValue').textContent=e.target.value+'%'};
  let objectOpacityEditing=false,objectOpacityChanged=false;
  const beginObjectOpacityEdit=()=>{if(!objectOpacityEditing&&currentSelection().some(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked)){snapshot();objectOpacityEditing=true;objectOpacityChanged=false}};
  $('objectOpacity').onkeydown=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))beginObjectOpacityEdit()};
  $('objectOpacity').oninput=e=>{
    $('objectOpacityValue').textContent=e.target.value+'%';
    const selection=currentSelection().filter(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked);
    if(selection.length){beginObjectOpacityEdit();selection.forEach(object=>object.opacity=Number(e.target.value));objectOpacityChanged=true;render();markLearningComplete('Изменить прозрачность')}
  };
  $('objectOpacity').onchange=()=>{if(!objectOpacityEditing)return;if(objectOpacityChanged)finishChange();else history.pop();objectOpacityEditing=false;objectOpacityChanged=false};
  let strokeOpacityChanged=false;
  const beginStrokeOpacityEdit=()=>{if(!strokeOpacityEditing&&editableSelection(selectionContents(currentSelection())).length){snapshot();strokeOpacityEditing=true;strokeOpacityChanged=false}};
  $('strokeOpacity').oninput=e=>{
    const value=Math.max(0,Math.min(100,Number(e.target.value)||0));
    $('strokeOpacityValue').textContent=`${value}%`;
    const selection=editableSelection(selectionContents(currentSelection()));
    if(selection.length){beginStrokeOpacityEdit();selection.forEach(object=>object.strokeOpacity=value);strokeOpacityChanged=true;render()}
    else if(!currentSelection().length){settings.stroke_opacity=value;save()}
  };
  $('strokeOpacity').onchange=()=>{
    if(!strokeOpacityEditing)return;
    if(strokeOpacityChanged)finishChange();else history.pop();
    strokeOpacityEditing=false;strokeOpacityChanged=false
  };
  let fillOpacityChanged=false;
  const beginFillOpacityEdit=()=>{if(!fillOpacityEditing&&editableSelection(selectionContents(currentSelection())).length){snapshot();fillOpacityEditing=true;fillOpacityChanged=false}};
  $('fillOpacity').oninput=e=>{
    const value=Math.max(0,Math.min(100,Number(e.target.value)||0));
    $('fillOpacityValue').textContent=`${value}%`;
    const selection=editableSelection(selectionContents(currentSelection()));
    if(selection.length){beginFillOpacityEdit();selection.forEach(object=>object.fillOpacity=value);fillOpacityChanged=true;render()}
    else if(!currentSelection().length){settings.fill_opacity=value;save()}
  };
  $('fillOpacity').onchange=()=>{
    if(!fillOpacityEditing)return;
    if(fillOpacityChanged)finishChange();else history.pop();
    fillOpacityEditing=false;fillOpacityChanged=false
  };
  $('brushSize').onchange=e=>{
    const shapeWidth=toolUsesShapeStrokeWidth(tool),fallback=shapeWidth?4:8;
    const value=Number(e.target.value);
    const normalized=Number.isFinite(value)?Math.max(shapeWidth?0:1,Math.min(80,value)):fallback;
    if(shapeWidth)settings.shape_stroke_width=normalized;else settings.brush_size=normalized;
    e.target.value=normalized;save()
  };
  $('brushMode').onchange=e=>{settings.brush_mode=e.target.value;syncBrushMaskControls();save()};
  $('brushMaskSource').onchange=e=>{settings.brush_mask_source=e.target.value;syncBrushMaskControls();save()};
  $('brushMaskLayer').onchange=e=>{settings.brush_mask_layer=e.target.value;save()};
  $('blurRadius').onchange=e=>{settings.blur_radius=Math.max(1,Math.min(80,Number(e.target.value)||8));e.target.value=settings.blur_radius;save()};
  $('blurType').onchange=e=>{settings.blur_type=['gaussian','motion','surface'].includes(e.target.value)?e.target.value:'gaussian';save()};
  let layerOpacityEditing=false;
  $('layerOpacity').onpointerdown=()=>{if(!layerOpacityEditing){snapshot();layerOpacityEditing=true}};
  $('layerOpacity').onkeydown=e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)&&!layerOpacityEditing){snapshot();layerOpacityEditing=true}};
  $('layerOpacity').onchange=()=>{layerOpacityEditing=false};
  $('layerOpacity').oninput=e=>{const layer=layers.find(item=>item.id===activeLayer);if(!layer)return;layer.opacity=Number(e.target.value);layerOpacityById.set(layer.id,layer.opacity);$('layerOpacityValue').textContent=`${e.target.value}%`;render();save()};
  $('fillEnabled').onchange=e=>{setSelectionFillEnabled(e.target.checked);markLearningComplete('Изменить заливку')};
  $('panelFill').onchange=e=>setSelectionFillEnabled(e.target.checked);
  let colorEditChanged=false,colorEditControl=null;
  function finishColorEdit(){
    if(!colorEditControl)return;
    if(colorEditChanged)finishChange();else history.pop();
    colorEditChanged=false;colorEditControl=null
  }
  [['fillColor','fill','fill_color'],['strokeColor','stroke','stroke_color'],['shadowColor','shadowColor','shadow_color']].forEach(([control,key,settingKey])=>{
    $(control).onfocus=()=>{if(!colorEditControl){snapshot();colorEditControl=control;colorEditChanged=false}};
    $(control).oninput=()=>{
      colorEditChanged=true;
      settings[settingKey]=$(control).value;
      editableSelection(selectionContents(currentSelection())).forEach(object=>{object[key]=$(control).value});
      render();updateContrast()
    };
    $(control).onchange=finishColorEdit;$(control).onblur=finishColorEdit
  });
  $('shadowEnabled').onchange=event=>{
    snapshot();settings.shadow_enabled=event.target.checked;
    editableSelection(selectionContents(currentSelection())).forEach(object=>{object.shadowEnabled=event.target.checked;object.shadowColor=$('shadowColor').value});
    finishChange()
  };
  let strokeWidthEditing=false,strokeWidthChanged=false,cornerRadiusEditing=false;
  const beginStrokeWidthEdit=()=>{if(editableSelection(selectionContents()).length&&!strokeWidthEditing){snapshot();strokeWidthEditing=true;strokeWidthChanged=false}};
  const applyStrokeWidth=value=>{
    const selection=editableSelection(selectionContents()),width=Math.max(0,Math.min(80,Number(value)||0));
    if(!selection.length||!Number.isFinite(Number(value)))return;
    beginStrokeWidthEdit();
    selection.forEach(object=>{object.width=width;if(width>0)object.strokeEnabled=true});
    strokeWidthChanged=true;render()
  };
  const finishStrokeWidthEdit=()=>{
    if(!strokeWidthEditing)return;
    if(strokeWidthChanged)finishChange();else history.pop();
    strokeWidthEditing=false;strokeWidthChanged=false
  };
  function stepStrokeWidth(amount){
    const selection=editableSelection(selectionContents()),changes=selection.map(object=>({
      object,
      width:Math.max(0,Math.min(80,(Number(object.width)||0)+amount))
    })).filter(change=>change.width!==(Number(change.object.width)||0));
    if(!changes.length)return;
    snapshot();
    changes.forEach(({object,width})=>{object.width=width;if(width>0)object.strokeEnabled=true});
    finishChange()
  }
  $('strokeWidthDown').onclick=()=>stepStrokeWidth(-1);
  $('strokeWidthUp').onclick=()=>stepStrokeWidth(1);
  ['strokeWidth','strokeWidthContext'].forEach(id=>{
    const control=$(id);
    control.onfocus=beginStrokeWidthEdit;
    control.oninput=e=>{if(e.target.value!=='')applyStrokeWidth(e.target.value)};
    control.onchange=finishStrokeWidthEdit;
    control.onblur=finishStrokeWidthEdit
  });
  $('cornerRadius').onfocus=()=>{cornerRadiusEditing=false};
  $('cornerRadius').oninput=e=>{
    const selection=selectionContents().filter(object=>['rect','roundrect'].includes(object.type)&&!layers.find(layer=>layer.id===object.layer)?.locked);
    if(!selection.length)return;
    if(!cornerRadiusEditing){snapshot();cornerRadiusEditing=true}
    const radius=Math.max(0,Math.min(300,Number(e.target.value)||0));selection.forEach(object=>object.cornerRadius=radius);render()
  };
  $('cornerRadius').onchange=()=>{if(cornerRadiusEditing){cornerRadiusEditing=false;finishChange()}};
  $('strokeStyle').onchange=e=>{const selection=editableSelection(selectionContents());if(!selection.length)return;snapshot();selection.forEach(object=>object.dash=e.target.value);finishChange()};
  $('removeFill').onclick=removeSelectionFill;
  $('removeStroke').onclick=removeSelectionStroke;
  function applyImageAdjustmentPreset(mode){
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='image'&&typeof object.src==='string'&&object.src.startsWith('data:image/'));
    if(!selection.length){notify('Выберите растровый объект для коррекции');return}
    const setting=mode==='grayscale'?{saturation:-100}:mode==='vibrance'?{vibrance:80}:{contrast:28};
    snapshot();
    selection.forEach(object=>{object.imageAdjustments={...(object.imageAdjustments||{}),...setting}});
    finishChange();
    notify(mode==='grayscale'?'Применён неразрушающий чёрно-белый пресет':mode==='vibrance'?'Применён неразрушающий Vibrance':'Применён неразрушающий Levels')
  }
  $('adjustGrayscale').onclick=()=>applyImageAdjustmentPreset('grayscale');
  $('adjustVibrance').onclick=()=>applyImageAdjustmentPreset('vibrance');
  $('adjustLevels').onclick=()=>applyImageAdjustmentPreset('levels');
  let imageRetouchEditing=false;
  document.querySelectorAll('[data-image-adjustment]').forEach(control=>{
    control.oninput=event=>{
      const selection=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='image'&&typeof object.src==='string'&&object.src.startsWith('data:image/'));
      if(!selection.length)return;
      if(!imageRetouchEditing){snapshot();imageRetouchEditing=true}
      const key=event.target.dataset.imageAdjustment,value=Number(event.target.value);
      selection.forEach(object=>{object.imageAdjustments={...(object.imageAdjustments||{}),[key]:value}});
      clearRenderCaches();
      render()
    };
    control.onchange=()=>{
      if(imageRetouchEditing){imageRetouchEditing=false;finishChange()}
    }
  });
  $('resetImageAdjustments').onclick=()=>{
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='image'&&object.imageAdjustments);
    if(!selection.length)return;
    snapshot();selection.forEach(object=>delete object.imageAdjustments);finishChange();notify('Коррекция изображений сброшена')
  };
  $('importImageLut').onclick=()=>$('imageLutFile').click();
  $('imageLutFile').onchange=event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    if(file.size>2*1024*1024){notify('.cube-файл не должен превышать 2 МиБ');return}
    if(currentProjectRole==='viewer'){notify('Проект открыт только для просмотра');return}
    const selectedIds=new Set(editableSelection(selectionContents(currentSelection()))
      .filter(object=>object.type==='image'&&typeof object.src==='string'&&object.src.startsWith('data:image/'))
      .map(object=>object.id));
    if(!selectedIds.size){notify('Выберите разблокированное изображение для LUT');return}
    const reader=new FileReader();
    reader.onerror=()=>notify('Не удалось прочитать .cube-файл');
    reader.onload=()=>{
      try{
        const lut=window.FloxImageAdjustments.parseCube(String(reader.result||''));
        const targets=editableSelection(selectionContents(currentSelection()))
          .filter(object=>selectedIds.has(object.id)&&object.type==='image');
        if(!targets.length){notify('Выбранные изображения больше недоступны');return}
        snapshot();targets.forEach(object=>{object.imageLut=lut});finishChange();
        notify(`3D LUT «${lut.title||file.name}» применён к ${targets.length} изображению(ям)`)
      }catch(error){
        notify(error instanceof Error?error.message:'Не удалось разобрать .cube-файл')
      }
    };
    reader.readAsText(file)
  };
  $('resetImageLut').onclick=()=>{
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='image'&&object.imageLut);
    if(!selection.length)return;
    snapshot();selection.forEach(object=>delete object.imageLut);finishChange();notify('3D LUT удалён')
  };
  $('resetImageClone').onclick=()=>{
    const selection=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='image'&&Array.isArray(object.cloneStrokes)&&object.cloneStrokes.length);
    if(!selection.length)return;
    snapshot();selection.forEach(object=>delete object.cloneStrokes);finishChange();notify('Мазки штампа очищены')
  };
  document.querySelectorAll('[data-model3d-rotation], [data-model3d-depth]').forEach(control=>{
    control.oninput=event=>{
      const models=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='model3d');
      if(!models.length)return;
      if(!model3dEditing){snapshot();model3dEditing=true}
      const key=event.target.dataset.model3dRotation||'depth',value=Number(event.target.value);
      models.forEach(object=>{object[key]=value});
      clearRenderCaches();render()
    };
    control.onchange=()=>{
      if(model3dEditing){model3dEditing=false;finishChange()}
    }
  });
  $('model3dGeometry').onchange=event=>{
    const models=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='model3d');
    if(!models.length)return;
    snapshot();models.forEach(object=>{object.geometry=event.target.value;if(event.target.value!=='custom')delete object.meshData});finishChange()
  };
  $('resetModel3d').onclick=()=>{
    const models=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='model3d');
    if(!models.length)return;
    snapshot();models.forEach(object=>{object.geometry='cube';delete object.meshData;object.rotationX=24;object.rotationY=38;object.rotationZ=0;object.depth=1});finishChange();notify('Параметры 3D-модели сброшены')
  };
  $('importModel3d').onclick=()=>$('model3dFile').click();
  $('model3dFile').onchange=event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    if(file.size>5*1024*1024){notify('OBJ-файл не должен превышать 5 МиБ');return}
    if(currentProjectRole==='viewer'){notify('Проект открыт только для просмотра');return}
    if(layers.find(layer=>layer.id===activeLayer)?.locked){notify('Активный слой заблокирован');return}
    const reader=new FileReader();
    reader.onerror=()=>notify('Не удалось прочитать OBJ-файл');
    reader.onload=()=>{
      try{
        const meshData=window.FloxModel3DGeometry.parseOBJ(String(reader.result||'')),size=480;
        const object={
          id:crypto.randomUUID(),type:'model3d',geometry:'custom',meshData,name:file.name.slice(0,160),
          x:(canvas.width-size)/2,y:(canvas.height-size)/2,x2:(canvas.width+size)/2,y2:(canvas.height+size)/2,
          opacity:Number($('opacity').value),fill:fillColor.value,stroke:strokeColor.value,
          width:Math.max(1,Number(settings.shape_stroke_width)||1.5),layer:activeLayer,frame:currentFrame
        };
        snapshot();objects.push(object);selectedIds=new Set([object.id]);selectedId=object.id;finishChange();
        notify(`OBJ-модель импортирована: ${meshData.vertices.length} вершин, ${meshData.faces.length} треугольников`)
      }catch(error){
        notify(error instanceof Error?error.message:'Не удалось разобрать OBJ-файл')
      }
    };
    reader.readAsText(file)
  };
  $('exportModel3d').onclick=()=>{
    const models=editableSelection(selectionContents(currentSelection())).filter(object=>object.type==='model3d');
    if(models.length!==1){notify('Выберите одну 3D-модель для экспорта');return}
    try{
      const object=models[0],mesh=window.FloxModel3DGeometry.meshDataFor(object.geometry||'cube',object.meshData);
      const contents=window.FloxModel3DGeometry.serializeOBJ(mesh,{
        rotation:{x:object.rotationX??24,y:object.rotationY??38,z:object.rotationZ??0},depth:object.depth??1
      }),url=URL.createObjectURL(new Blob([contents],{type:'text/plain;charset=utf-8'}));
      const link=document.createElement('a'),base=String(object.name||'model').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\.obj$/i,'')||'model';
      link.href=url;link.download=`${base}.obj`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      notify('3D-модель экспортирована в OBJ')
    }catch(error){
      notify(error instanceof Error?error.message:'Не удалось экспортировать 3D-модель')
    }
  };
  let mediaClipEditing=false,mediaClipChanged=false;
  document.querySelectorAll('#mediaClipStart,#mediaClipDuration,#mediaClipVolume,#mediaClipFadeIn,#mediaClipFadeOut').forEach(control=>{
    control.onfocus=()=>{mediaClipEditing=false;mediaClipChanged=false};
    control.oninput=event=>{
      const selection=editableSelection(selectionContents(currentSelection())).filter(isTimelineMedia);
      if(!selection.length)return;
      if(!mediaClipEditing){snapshot();mediaClipEditing=true}
      const value=Number(event.target.value);
      if(!Number.isFinite(value))return;
      selection.forEach(object=>{
        if(event.target.id==='mediaClipStart'){
          const nextFrame=Math.max(1,Math.min(5000,Math.round(value)));
          const nextDuration=Math.min(Math.max(1,Number(object.durationFrames)||1),5000-nextFrame+1);
          object.audioVolumeKeyframes=FloxMediaAudio.fitVolumeKeyframes(object,nextFrame,nextDuration,true);
          object.audioFadeInFrames=Math.min(object.audioFadeInFrames??0,nextDuration);
          object.audioFadeOutFrames=Math.min(object.audioFadeOutFrames??0,nextDuration);
          object.frame=nextFrame;object.durationFrames=nextDuration;
          frameCount=Math.max(frameCount,object.frame+object.durationFrames-1)
        }else if(event.target.id==='mediaClipDuration'){
          const nextDuration=Math.max(1,Math.min(5000-object.frame+1,Math.round(value)));
          object.audioVolumeKeyframes=FloxMediaAudio.fitVolumeKeyframes(object,object.frame,nextDuration,false);
          object.audioFadeInFrames=Math.min(object.audioFadeInFrames??0,nextDuration);
          object.audioFadeOutFrames=Math.min(object.audioFadeOutFrames??0,nextDuration);
          object.durationFrames=nextDuration;
          frameCount=Math.max(frameCount,object.frame+object.durationFrames-1)
        }else if(event.target.id==='mediaClipFadeIn'){
          object.audioFadeInFrames=Math.max(0,Math.min(Number(object.durationFrames)||1,Math.round(value)));
          const player=timelineMediaPlayers.get(object.id);if(player)player.volume=FloxMediaAudio.effectiveVolumeAtFrame(object,currentFrame)/100
        }else if(event.target.id==='mediaClipFadeOut'){
          object.audioFadeOutFrames=Math.max(0,Math.min(Number(object.durationFrames)||1,Math.round(value)));
          const player=timelineMediaPlayers.get(object.id);if(player)player.volume=FloxMediaAudio.effectiveVolumeAtFrame(object,currentFrame)/100
        }else{
          const currentVolume=Math.max(0,Math.min(100,value));
          if(isMediaOnFrame(object,currentFrame)&&object.audioVolumeKeyframes?.length){
            object.audioVolumeKeyframes=FloxMediaAudio.setVolumeKeyframe(object,currentFrame,currentVolume)
          }else object.audioVolume=currentVolume;
          const player=timelineMediaPlayers.get(object.id);if(player)player.volume=FloxMediaAudio.effectiveVolumeAtFrame(object,currentFrame)/100
        }
      });
      mediaClipChanged=true;syncTimelineControls();clearRenderCaches();renderTimeline();render()
    };
    control.onchange=()=>{
      if(mediaClipEditing&&mediaClipChanged){mediaClipEditing=false;mediaClipChanged=false;finishChange()}
    }
  });
  $('addAudioVolumeKeyframe').onclick=()=>{
    const selection=editableSelection(selectionContents(currentSelection())).filter(isTimelineMedia);
    if(selection.length!==1||!isMediaOnFrame(selection[0],currentFrame)){notify('Выберите один активный аудио- или видеоклип на текущем кадре');return}
    const object=selection[0];
    try{
      snapshot();
      object.audioVolumeKeyframes=FloxMediaAudio.setVolumeKeyframe(object,currentFrame,Number($('mediaClipVolume').value));
      finishChange();notify(`Ключ громкости установлен на кадре ${currentFrame}`)
    }catch(error){notify(error.message);console.error('Could not set media volume keyframe',error)}
  };
  $('removeAudioVolumeKeyframe').onclick=()=>{
    const selection=editableSelection(selectionContents(currentSelection())).filter(isTimelineMedia);
    if(selection.length!==1||!isMediaOnFrame(selection[0],currentFrame)){notify('Выберите один активный аудио- или видеоклип на текущем кадре');return}
    const object=selection[0];
    try{
      const keyframes=FloxMediaAudio.removeVolumeKeyframe(object,currentFrame);
      if(keyframes.length===(object.audioVolumeKeyframes||[]).length)return;
      snapshot();object.audioVolumeKeyframes=keyframes;finishChange();notify(`Ключ громкости удалён с кадра ${currentFrame}`)
    }catch(error){notify(error.message);console.error('Could not remove media volume keyframe',error)}
  };
  $('gradientEnabled').onchange=e=>{settings.fill_gradient_enabled=e.target.checked;save()};
  $('gradientType').onchange=e=>{settings.fill_gradient_type=e.target.value;save();render()};
  $('gradientAngle').onchange=e=>{settings.fill_gradient_angle=Math.max(-360,Math.min(360,Number(e.target.value)||0));e.target.value=settings.fill_gradient_angle;save();render()};
  $('fillPattern').onchange=e=>{
    settings.fill_pattern=['none','dots','grid','stripes','checker'].includes(e.target.value)?e.target.value:'none';
    const selection=editableSelection(selectionContents(currentSelection()));
    if(selection.length){snapshot();selection.forEach(object=>{object.fillPattern=patternForObject();object.fillEnabled=true});finishChange()}
    else save();
  };
  $('fillPatternSize').onchange=e=>{settings.fill_pattern_size=Math.max(8,Math.min(128,Number(e.target.value)||24));e.target.value=settings.fill_pattern_size;save();render()};
  $('fillPatternColor').oninput=e=>{settings.fill_pattern_color=e.target.value;save();render()};
  $('addGradientStop').onclick=()=>{
    const stops=settings.fill_gradient_stops.slice().sort((a,b)=>a.offset-b.offset);
    if(stops.length>=16){notify('В градиенте может быть не более 16 стопов');return}
    let gapStart=stops[0],gapEnd=stops[1];
    for(let i=1;i<stops.length-1;i++)if(stops[i+1].offset-stops[i].offset>gapEnd.offset-gapStart.offset){gapStart=stops[i];gapEnd=stops[i+1]}
    settings.fill_gradient_stops.push({offset:(gapStart.offset+gapEnd.offset)/2,color:gapStart.color});
    settings.fill_gradient_stops.sort((a,b)=>a.offset-b.offset);renderGradientStops();save();render()
  };
  $('applyGradient').onclick=()=>{
    const selection=currentSelection().filter(object=>!layers.find(layer=>layer.id===object.layer)?.locked);
    if(!selection.length){notify('Выберите фигуры на разблокированном слое');return}
    snapshot();selection.forEach(object=>{object.fillEnabled=true;object.fillGradient=gradientForObject()});$('fillEnabled').checked=true;$('panelFill').checked=true;finishChange()
  };
  $('removeGradient').onclick=()=>{
    const selection=currentSelection().filter(object=>!layers.find(layer=>layer.id===object.layer)?.locked);
    if(!selection.length){notify('Выберите фигуры на разблокированном слое');return}
    snapshot();selection.forEach(object=>delete object.fillGradient);settings.fill_gradient_enabled=false;$('gradientEnabled').checked=false;finishChange()
  };
  function vectorBooleanOperation(operation){
    const selection=currentSelection();
    if(selection.length<2){notify('Выберите минимум два объекта для булевой операции');return}
    if(selection.some(object=>!['rect','roundrect','ellipse','triangle','polygon','star'].includes(object.type))){notify('Булевы операции поддерживают только замкнутые векторные фигуры');return}
    if(selection.some(object=>object.locked||layers.find(layer=>layer.id===object.layer)?.locked)){notify('Разблокируйте все выбранные фигуры');return}
    if(selection.some(object=>object.frame!==currentFrame)||selection.some(object=>object.frame!==selection[0].frame)||selection.some(object=>object.layer!==selection[0].layer)){notify('Для булевой операции выберите фигуры одного кадра и слоя');return}
    let result;
    try{result=FloxVectorGeometry.booleanOperation(operation,selection)}
    catch(error){notify(error.message||'Не удалось выполнить булеву операцию');return}
    const insertionIndex=Math.min(...selection.map(object=>objects.indexOf(object))),first=selection[0];
    const style={...first,fill:first.fill&&first.fill!=='transparent'?first.fill:fillColor.value,fillEnabled:true};
    delete style.id;delete style.points;delete style.rings;
    snapshot();
    const ids=new Set(selection.map(object=>object.id));
    objects=objects.filter(object=>!ids.has(object.id));
    const created=result.map(geometry=>({...style,...geometry,id:crypto.randomUUID(),rotation:0,layer:first.layer,frame:first.frame}));
    objects.splice(Math.max(0,insertionIndex),0,...created);
    selectedIds=new Set(created.map(object=>object.id));selectedId=created[0]?.id||null;
    finishChange();notify(created.length?(operation==='union'?'Фигуры объединены в векторный контур':operation==='subtract'?'Выбранные фигуры вычтены':'Пересечение сохранено векторным контуром'):'Результат пуст: выбранные фигуры удалены')
  }
  document.querySelectorAll('[data-boolean]').forEach(b=>b.onclick=()=>vectorBooleanOperation({union:'union',subtract:'subtract',intersect:'intersect'}[b.dataset.boolean]));
  $('offsetPolygon').onclick=offsetSelectedPolygon;
  $('simplifyPolygon').onclick=simplifySelectedPolygon;
  const projectPluginStorageKey='floxzert-project-plugins';
  const pluginShapeTypes=['rect','roundrect','ellipse','triangle','polygon','star'];
  function isPluginFinite(value,limit=1_000_000_000){return typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=limit}
  function validateProjectPlugin(manifest){
    if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))throw new Error('Манифест плагина должен быть JSON-объектом');
    if(typeof manifest.id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(manifest.id)||typeof manifest.name!=='string'||!manifest.name.trim()||manifest.name.length>100||typeof manifest.version!=='string'||!manifest.version.trim()||manifest.api!=='1')throw new Error('Проверьте id, name, version и api: "1" в манифесте');
    const permissions=manifest.permissions;
    if(!Array.isArray(permissions)||new Set(permissions).size!==permissions.length||permissions.some(permission=>!['project.read','project.write'].includes(permission)))throw new Error('Плагин может запрашивать только project.read и project.write');
    if(!Array.isArray(manifest.actions)||manifest.actions.length<1||manifest.actions.length>100)throw new Error('Плагин должен содержать от 1 до 100 действий');
    for(const [index,action] of manifest.actions.entries()){
      if(!action||typeof action!=='object'||Array.isArray(action))throw new Error(`Действие ${index+1} должно быть объектом`);
      const keys=Object.keys(action),hasOnly=allowed=>keys.every(key=>allowed.includes(key));
      if(action.type==='add_shape'){
        if(!hasOnly(['type','shape','x','y','width','height','fill','stroke','frame'])||!pluginShapeTypes.includes(action.shape))throw new Error(`Неверное описание фигуры в действии ${index+1}`);
        for(const [key,fallback] of [['x',100],['y',100],['width',100],['height',100]])if(!isPluginFinite(action[key]??fallback)||(key==='width'||key==='height')&&(action[key]??fallback)<=0)throw new Error(`Проверьте ${key} в действии ${index+1}`);
        if(action.fill!==undefined&&!/^#[0-9a-f]{6}$/i.test(action.fill)||action.stroke!==undefined&&!/^#[0-9a-f]{6}$/i.test(action.stroke))throw new Error(`Проверьте цвет фигуры в действии ${index+1}`);
        if(action.frame!==undefined&&(!Number.isInteger(action.frame)||action.frame<1||action.frame>5000))throw new Error(`Неверный кадр в действии ${index+1}`)
      }else if(action.type==='set_background'){
        if(!hasOnly(['type','color'])||typeof action.color!=='string'||!/^#[0-9a-f]{6}$/i.test(action.color))throw new Error(`Неверный цвет фона в действии ${index+1}`)
      }else if(action.type==='update_object'){
        if(!hasOnly(['type','target','properties'])||typeof action.target!=='string'||!action.target.trim()||!action.properties||typeof action.properties!=='object'||Array.isArray(action.properties))throw new Error(`Неверное обновление объекта в действии ${index+1}`);
        const allowed=['name','opacity','fill','stroke','width','x','y','rotation','fillEnabled'],properties=Object.keys(action.properties);
        if(!properties.length||properties.some(key=>!allowed.includes(key)))throw new Error(`Недопустимое свойство в действии ${index+1}`);
        for(const key of ['opacity','width','x','y','rotation'])if(action.properties[key]!==undefined&&!isPluginFinite(action.properties[key],key==='rotation'?36000:1_000_000_000))throw new Error(`Неверное значение ${key} в действии ${index+1}`);
        const value=action.properties;
        if(value.name!==undefined&&(typeof value.name!=='string'||!value.name.trim()||value.name.length>160)||value.opacity!==undefined&&(value.opacity<0||value.opacity>100)||value.width!==undefined&&(value.width<0||value.width>80)||value.fillEnabled!==undefined&&typeof value.fillEnabled!=='boolean'||['fill','stroke'].some(key=>value[key]!==undefined&&(typeof value[key]!=='string'||!/^#[0-9a-f]{6}$/i.test(value[key]))))throw new Error(`Недопустимое значение свойства в действии ${index+1}`)
      }else if(action.type==='translate_object'){
        if(!hasOnly(['type','target','dx','dy'])||typeof action.target!=='string'||!action.target.trim()||!isPluginFinite(action.dx)||!isPluginFinite(action.dy))throw new Error(`Неверный перенос объекта в действии ${index+1}`)
      }else if(action.type==='adjust_image'){
        if(!hasOnly(['type','target','adjustments'])||typeof action.target!=='string'||!action.target.trim()||!action.adjustments||typeof action.adjustments!=='object'||Array.isArray(action.adjustments))throw new Error(`Неверная коррекция изображения в действии ${index+1}`);
        const adjustments=window.FloxImageAdjustments.validateAdjustments(action.adjustments);
        if(!Object.keys(adjustments).length)throw new Error(`Коррекция изображения в действии ${index+1} пуста`)
      }else if(action.type==='set_audio_volume'){
        if(!hasOnly(['type','target','frame','volume'])||typeof action.target!=='string'||!action.target.trim()||!Number.isInteger(action.frame)||action.frame<1||action.frame>5000||!isPluginFinite(action.volume,100)||action.volume<0)throw new Error(`Неверный ключ громкости в действии ${index+1}`)
      }else if(action.type==='set_audio_fades'){
        if(!hasOnly(['type','target','fadeInFrames','fadeOutFrames'])||typeof action.target!=='string'||!action.target.trim()||!Number.isInteger(action.fadeInFrames)||action.fadeInFrames<0||action.fadeInFrames>5000||!Number.isInteger(action.fadeOutFrames)||action.fadeOutFrames<0||action.fadeOutFrames>5000)throw new Error(`Неверные фейды аудио в действии ${index+1}`)
      }else throw new Error(`Неизвестный тип действия в строке ${index+1}`)
    }
    if(!permissions.includes('project.read')||!permissions.includes('project.write'))throw new Error('Плагину проекта нужны разрешения project.read и project.write');
    return manifest
  }
  function persistProjectPlugins(plugins=installedPlugins){
    const value=JSON.stringify(plugins);
    if(value.length>250000)throw new Error('Общий размер плагинов превышает лимит 250 КБ');
    localStorage.setItem(projectPluginStorageKey,value)
  }
  function renderProjectPlugins(){
    const list=$('projectPluginList');list.replaceChildren();
    installedPlugins.forEach(manifest=>{
      const row=document.createElement('div');row.className='plugin-action-row';
      const label=document.createElement('span');label.textContent=`${manifest.name} · ${manifest.version}`;
      const run=document.createElement('button');run.type='button';run.textContent='Запустить';run.onclick=()=>runProjectPlugin(manifest);
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.title='Удалить плагин';remove.onclick=()=>{
        const nextPlugins=installedPlugins.filter(item=>item.id!==manifest.id);
        try{persistProjectPlugins(nextPlugins);installedPlugins=nextPlugins;renderProjectPlugins();notify(`Плагин ${manifest.name} удалён`)}catch(error){console.error('Project plugin removal failed',error);notify(error.message)}
      };
      row.append(label,run,remove);list.appendChild(row)
    })
  }
  function loadProjectPlugins(){
    try{
      const parsed=JSON.parse(localStorage.getItem(projectPluginStorageKey)||'[]');
      if(!Array.isArray(parsed)||parsed.length>20)throw new Error('Список плагинов повреждён или превышает лимит');
      installedPlugins=parsed.map(validateProjectPlugin);
      renderProjectPlugins()
    }catch(error){installedPlugins=[];renderProjectPlugins();console.error('Project plugin registry could not be loaded',error);notify('Не удалось загрузить список плагинов проекта')}
  }
  $('importProjectPlugin').onclick=()=>$('projectPluginFile').click();
  $('projectPluginFile').onchange=event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    if(file.size>100000){notify('Манифест плагина не должен превышать 100 КБ');return}
    const reader=new FileReader();
    reader.onerror=()=>{console.error('Project plugin manifest read failed',reader.error);notify('Не удалось прочитать манифест плагина')};
    reader.onload=()=>{
      try{
        const manifest=validateProjectPlugin(JSON.parse(reader.result));
        if(installedPlugins.some(item=>item.id===manifest.id))throw new Error('Плагин с таким id уже установлен');
        if(installedPlugins.length>=20)throw new Error('Можно установить не более 20 плагинов');
        const nextPlugins=[...installedPlugins,manifest];persistProjectPlugins(nextPlugins);installedPlugins=nextPlugins;renderProjectPlugins();notify(`Плагин ${manifest.name} установлен`)
      }catch(error){console.error('Project plugin installation failed',error);notify(error.message||'Не удалось установить плагин')}
    };
    reader.readAsText(file)
  };
  function findProjectPluginTarget(items,target){
    const matches=[];
    const visit=list=>list.forEach(item=>{if(item.id===target||item.name===target)matches.push(item);if(Array.isArray(item.children))visit(item.children)});
    visit(items);
    if(matches.length!==1)throw new Error(matches.length?'Имя объекта неоднозначно; укажите id':'Объект плагина не найден');
    return matches[0]
  }
  function runProjectPlugin(manifest){
    try{
      validateProjectPlugin(manifest);
      const nextObjects=JSON.parse(JSON.stringify(objects)),nextSettings={...settings},createdIds=[],updatedIds=[];
      let nextBackground=settings.background_color||'#fbfaf7';
      for(const action of manifest.actions){
        if(action.type==='set_background'){
          nextBackground=action.color;nextSettings.background_color=action.color
        }else if(action.type==='add_shape'){
          const targetLayer=layers.find(layer=>layer.id===activeLayer&&!layer.locked)||layers.find(layer=>!layer.locked&&layer.visible!==false);
          if(!targetLayer)throw new Error('Нет доступного разблокированного слоя');
          const frame=action.frame??currentFrame;
          if(frame>frameCount)throw new Error('Кадр плагина выходит за длительность проекта');
          const x=action.x??100,y=action.y??100,width=action.width??100,height=action.height??100,id=crypto.randomUUID();
          nextObjects.push({id,type:action.shape,x,y,x2:x+width,y2:y+height,fill:action.fill||'#f0a36b',stroke:action.stroke||'#24242a',width:2,fillEnabled:true,strokeEnabled:true,opacity:100,layer:targetLayer.id,frame});
          createdIds.push(id)
        }else{
          const target=findProjectPluginTarget(nextObjects,action.target);
          if(action.type==='adjust_image'){
            if(target.type!=='image')throw new Error('Плагин может корректировать только растровое изображение');
            target.imageAdjustments={...(target.imageAdjustments||{}),...window.FloxImageAdjustments.validateAdjustments(action.adjustments)}
          }else if(action.type==='set_audio_volume'){
            if(!isTimelineMedia(target))throw new Error('Плагин может менять громкость только у аудио- или видеоклипа');
            target.audioVolumeKeyframes=FloxMediaAudio.setVolumeKeyframe(target,action.frame,action.volume)
          }else if(action.type==='set_audio_fades'){
            if(!isTimelineMedia(target))throw new Error('Плагин может менять фейды только у аудио- или видеоклипа');
            const duration=Number(target.durationFrames)||1;
            if(action.fadeInFrames>duration||action.fadeOutFrames>duration)throw new Error('Длительность фейда превышает длину клипа');
            target.audioFadeInFrames=action.fadeInFrames;target.audioFadeOutFrames=action.fadeOutFrames
          }else if(action.type==='translate_object'){
            if(!Number.isFinite(target.x)||!Number.isFinite(target.y))throw new Error('Объект не поддерживает перенос');
            translateObjectGeometry(target,action.dx,action.dy)
          }else{
            const properties={...action.properties};
            const dx=properties.x===undefined?0:properties.x-target.x,dy=properties.y===undefined?0:properties.y-target.y;
            delete properties.x;delete properties.y;
            if(dx||dy)translateObjectGeometry(target,dx,dy);
            Object.assign(target,properties)
          }
          if(nextObjects.includes(target))updatedIds.push(target.id)
        }
      }
      if(createdIds.length&&nextObjects.length>100000)throw new Error('Достигнут лимит объектов проекта');
      snapshot();objects=nextObjects;settings=nextSettings;settings.background_color=nextBackground;$('backgroundColor').value=nextBackground;
      if(createdIds.length||updatedIds.length){selectedIds=new Set([...createdIds,...updatedIds]);selectedId=createdIds[0]||updatedIds[0]||null}
      finishChange();notify(`Плагин ${manifest.name}: выполнено действий — ${manifest.actions.length}`)
    }catch(error){console.error(`Project plugin ${manifest.id} failed`,error);notify(error.message||'Плагин не выполнен')}
  }
  $('addLayer').onclick=$('layerAddPanel').onclick=()=>{const l={id:'layer-'+Date.now(),name:`Слой ${layers.length+1}`,visible:true,locked:false,opacity:100};const backgroundIndex=layers.findIndex(layer=>layer.id==='layer-3'||/фон/i.test(layer.name));snapshot();layers.splice(backgroundIndex<0?layers.length:backgroundIndex,0,l);activeLayer=l.id;renderLayers();renderTimeline();render();save()};
  $('createMotionTween').onclick=()=>{
    const selection=currentSelection();
    if(!selection.length){notify('Выберите один или несколько объектов для motion tween');return}
    const sources=selection.filter(source=>!source.generatedTween&&source.frame===currentFrame&&!layers.find(layer=>layer.id===source.layer)?.locked);
    if(!sources.length){notify('Выберите разблокированные объекты текущего кадра');return}
    if(sources.length!==selection.length){notify('Пропущены промежуточные или заблокированные объекты')}
    if(sources.some(source=>objects.some(o=>o.trackId===source.trackId&&source.trackId&&o.frame>currentFrame))){notify('У одного из объектов уже есть следующий ключевой кадр');return}
    const duration=Math.max(2,Math.min(500,Number($('tweenDuration').value)||settings.motion_tween_duration||12));
    settings.motion_tween_duration=duration;$('tweenDuration').value=duration;
    const targetFrame=currentFrame+duration;
    if(targetFrame>5000){notify('Достигнут предел таймлайна (5000 кадров)');return}
    snapshot();
    const endpoints=[];
    sources.forEach(source=>{
      const trackId=source.trackId||crypto.randomUUID();
      source.trackId=trackId;
      source.easing=settings.tween_easing||'linear';
      const endpoint=cloneObjectToFrame(source,targetFrame);
      endpoint.trackId=trackId;
      objects.push(endpoint);endpoints.push(endpoint);
    });
    frameCount=Math.max(frameCount,targetFrame);
    currentFrame=targetFrame;
    settings.loop_end=Math.max(settings.loop_end,targetFrame);
    syncTimelineControls();
    selectedIds=new Set(endpoints.map(endpoint=>endpoint.id));selectedId=endpoints[0]?.id||null;
    finishChange();
    notify(`Создан tween на ${duration} кадров. Переместите/поверните конечную позу у выделенных объектов.`);
  };
  $('tweenDuration').onchange=e=>{
    settings.motion_tween_duration=Math.max(2,Math.min(500,Number(e.target.value)||12));
    e.target.value=settings.motion_tween_duration;save();
  };
  function setBlankKeyframe(layerId,frame,isBlank){
    const frames=settings.blank_keyframes[layerId]||[];
    settings.blank_keyframes[layerId]=isBlank?[...new Set([...frames,frame])].sort((a,b)=>a-b):frames.filter(item=>item!==frame);
    if(!settings.blank_keyframes[layerId].length)delete settings.blank_keyframes[layerId];
  }
  function copyBlankKeyframes(sourceFrame,targetFrame){
    for(const layer of layers){
      const sourceIsBlank=settings.blank_keyframes[layer.id]?.includes(sourceFrame);
      setBlankKeyframe(layer.id,targetFrame,Boolean(sourceIsBlank))
    }
  }
  $('addLayerKeyframe').onclick=()=>{
    const layer=layers.find(item=>item.id===activeLayer);
    if(!layer||layer.locked){notify('Разблокируйте активный слой, чтобы добавить ключевой кадр');return}
    if(objects.some(object=>object.layer===activeLayer&&object.frame===currentFrame)){notify('В активном слое уже есть ключевой кадр');return}
    let sourceFrame=currentFrame,base=currentObjects(currentFrame).filter(object=>object.layer===activeLayer);
    if(!base.length){
      for(let frame=currentFrame-1;frame>=1;frame--){
        if(settings.blank_keyframes[activeLayer]?.includes(frame))break;
        base=currentObjects(frame).filter(object=>object.layer===activeLayer);
        if(base.length){sourceFrame=frame;break}
      }
    }
    if(!base.length){notify('Нет содержимого для создания ключевого кадра');return}
    snapshot();setBlankKeyframe(activeLayer,currentFrame,false);
    const copies=base.map(object=>cloneObjectToFrame(object,currentFrame));
    objects.push(...copies);selectedIds=new Set(copies.map(object=>object.id));selectedId=copies[0]?.id||null;
    finishChange();notify(`Содержимое кадра ${sourceFrame} сохранено в ключевом кадре ${currentFrame}`)
  };
  $('addBlankKeyframe').onclick=()=>{
    const layer=layers.find(item=>item.id===activeLayer);
    if(!layer||layer.locked){notify('Разблокируйте активный слой, чтобы добавить пустой ключевой кадр');return}
    snapshot();objects=objects.filter(object=>object.layer!==activeLayer||object.frame!==currentFrame);
    setBlankKeyframe(activeLayer,currentFrame,true);selectedIds.clear();selectedId=null;finishChange()
  };
  $('clearLayerFrame').onclick=()=>{
    const layer=layers.find(item=>item.id===activeLayer);
    if(!layer||layer.locked){notify('Разблокируйте активный слой, чтобы очистить кадр');return}
    snapshot();objects=objects.filter(object=>object.layer!==activeLayer||object.frame!==currentFrame);
    setBlankKeyframe(activeLayer,currentFrame,false);selectedIds.clear();selectedId=null;finishChange()
  };
  $('clearCanvasFrame').onclick=()=>{
    const frame=currentFrame;
    if(!window.confirm(`Очистить кадр ${frame} на всех слоях, включая скрытые и заблокированные? Действие можно отменить через Ctrl+Z.`))return;
    snapshot();
    objects=objects.filter(object=>object.frame!==frame);
    delete frameStates[frame];
    layers.forEach(layer=>setBlankKeyframe(layer.id,frame,true));
    selectedIds.clear();selectedId=null;finishChange();
    notify(`Кадр ${frame} очищен на всех слоях`)
  };
  $('deleteFrame').onclick=()=>{
    if(frameCount<=1){notify('В проекте должен остаться хотя бы один кадр');return}
    const deletedFrame=currentFrame;
    if(!window.confirm(`Удалить кадр ${deletedFrame} и сдвинуть последующие кадры? Действие можно отменить через Ctrl+Z.`))return;
    snapshot();
    objects=objects.filter(object=>object.frame!==deletedFrame);
    objects.forEach(object=>{if(object.frame>deletedFrame)object.frame--});
    const shiftedFrameStates={};
    Object.entries(frameStates).forEach(([key,value])=>{
      const frame=Number(key);
      if(!Number.isInteger(frame)||frame<1){shiftedFrameStates[key]=value;return}
      if(frame===deletedFrame)return;
      const targetFrame=frame>deletedFrame?frame-1:frame;
      shiftedFrameStates[targetFrame]=Array.isArray(value)
        ?value.map(object=>object&&typeof object==='object'?{...object,frame:targetFrame}:object)
        :value
    });
    frameStates=shiftedFrameStates;
    const shiftFrameNumber=frame=>frame>deletedFrame?frame-1:frame;
    settings.blank_keyframes=Object.fromEntries(
      Object.entries(settings.blank_keyframes||{}).map(([layerId,frames])=>[
        layerId,(Array.isArray(frames)?frames:[])
          .filter(frame=>frame!==deletedFrame).map(shiftFrameNumber)
      ]).filter(([,frames])=>frames.length)
    );
    settings.frame_markers=Object.fromEntries(
      Object.entries(settings.frame_markers||{})
        .filter(([frame])=>Number(frame)!==deletedFrame)
        .map(([frame,label])=>[String(shiftFrameNumber(Number(frame))),label])
    );
    frameCount--;
    currentFrame=Math.min(deletedFrame,frameCount);
    settings.loop_start=Math.max(1,Math.min(frameCount,shiftFrameNumber(settings.loop_start)));
    settings.loop_end=Math.max(settings.loop_start,Math.min(frameCount,shiftFrameNumber(settings.loop_end)));
    selectedIds.clear();selectedId=null;
    if(playing){playing=false;$('playButton').textContent='▶'}
    syncTimelineControls();
    finishChange();
    notify(`Кадр ${deletedFrame} удалён`)
  };
  $('addFrame').onclick=()=>{if(frameCount>=5000){notify('Достигнут предел таймлайна (5000 кадров)');return}snapshot();const sourceFrame=currentFrame,targetFrame=frameCount+1,prev=frameStates[sourceFrame]||objects.filter(o=>o.frame===sourceFrame);frameCount=targetFrame;currentFrame=targetFrame;objects=objects.filter(o=>o.frame!==targetFrame).concat(prev.map(object=>cloneObjectToFrame(object,targetFrame)));copyBlankKeyframes(sourceFrame,targetFrame);finishChange()};
  $('copyFrame').onclick=()=>{const next=currentFrame+1;if(next>5000){notify('Достигнут предел таймлайна (5000 кадров)');return}snapshot();frameCount=Math.max(frameCount,next);const sourceFrame=currentFrame,base=objects.filter(o=>o.frame===sourceFrame);objects=objects.filter(o=>o.frame!==next).concat(base.map(object=>cloneObjectToFrame(object,next)));copyBlankKeyframes(sourceFrame,next);currentFrame=next;markLearningComplete('Скопировать кадр');finishChange()};
  $('nextFrame').onclick=()=>{currentFrame=Math.min(frameCount,currentFrame+1);updateTimeline();render()};$('prevFrame').onclick=()=>{currentFrame=Math.max(1,currentFrame-1);updateTimeline();render()};$('firstFrame').onclick=()=>{currentFrame=1;updateTimeline();render()};$('lastFrame').onclick=()=>{currentFrame=frameCount;updateTimeline();render()};
  $('playButton').onclick=()=>{
    playing=!playing;
    $('playButton').textContent=playing?'Ⅱ':'▶';
    if(playing){
      if(settings.loop_enabled&&(currentFrame<settings.loop_start||currentFrame>settings.loop_end))currentFrame=settings.loop_start;
      $('audioPreview').pause();$('videoPreview').pause();
      timelineMediaPlayers.forEach(player=>{player.floxPlayRejected=false});
      syncTimelineMedia(currentFrame,true);playTick()
    }else syncTimelineMedia(currentFrame,false)
  };
  function playTick(){
    if(!playing)return;
    const end=settings.loop_enabled?settings.loop_end:frameCount;
    if(currentFrame>=end){
      if(settings.loop_enabled)currentFrame=settings.loop_start;
      else{playing=false;$('playButton').textContent='▶';syncTimelineMedia(currentFrame,false);return}
    }else currentFrame++;
    updateTimeline();render();
    setTimeout(playTick,1000/(Number(settings.timeline_fps||12)*Number(settings.playback_speed||1)));
  }
  $('onionButton').onclick=()=>{$('onionMode').value=settings.onion_mode==='off'?'normal':'off';$('onionMode').dispatchEvent(new Event('change'))};
  $('timelineFps').onchange=e=>{settings.timeline_fps=Math.max(1,Math.min(60,Number(e.target.value)||12));e.target.value=settings.timeline_fps;save()};
  $('onionMode').onchange=e=>{settings.onion_mode=e.target.value;onion=e.target.value!=='off';$('onionButton').classList.toggle('enabled',onion);save();render()};
  $('onionFrames').onchange=e=>{settings.onion_frames=Math.max(1,Math.min(12,Number(e.target.value)||2));e.target.value=settings.onion_frames;save();render()};
  $('loopEnabled').onchange=e=>{settings.loop_enabled=e.target.checked;save()};
  $('loopStart').onchange=e=>{settings.loop_start=Math.max(1,Math.min(frameCount,Number(e.target.value)||1));if(settings.loop_end<settings.loop_start)settings.loop_end=settings.loop_start;syncTimelineControls();save()};
  $('loopEnd').onchange=e=>{settings.loop_end=Math.max(settings.loop_start,Math.min(frameCount,Number(e.target.value)||frameCount));syncTimelineControls();save()};
  $('playbackSpeed').onchange=e=>{settings.playback_speed=Number(e.target.value);save()};
  $('tweenEasing').onchange=e=>{settings.tween_easing=e.target.value;const selected=objects.find(o=>o.id===selectedId);if(selected?.trackId)selected.easing=e.target.value;clearRenderCaches();save();render()};
  $('addFrameMarker').onclick=()=>{
    const label=prompt(`Название маркера для кадра ${currentFrame}:`,settings.frame_markers[currentFrame]||'');
    if(label===null)return;
    if(!label.trim())delete settings.frame_markers[currentFrame];
    else settings.frame_markers[currentFrame]=label.trim().slice(0,80);
    save();renderTimeline();
  };
  function changeZoom(direction){zoom=Math.max(.1,Math.min(8,Math.round((zoom+direction*.25)*100)/100));$('canvasWrap').style.transformOrigin='center';applyZoom()}
  $('zoomIn').onclick=()=>changeZoom(1);$('zoomOut').onclick=()=>changeZoom(-1);
  $('zoomValue').onclick=()=>{zoom=1;panOffset={x:0,y:0};$('canvasWrap').style.transformOrigin='center';applyZoom()};
  $('fitCanvas').onclick=()=>{zoom=1;panOffset={x:0,y:0};$('canvasWrap').style.transformOrigin='center';applyZoom()};
  function rotateSelection(degrees){
    const selection=currentSelection().filter(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked);
    if(!selection.length){notify('Сначала выделите объект, затем используйте стрелки поворота');return}
    snapshot();selection.forEach(object=>{object.rotation=((Number(object.rotation)||0)+degrees+360)%360});finishChange()
  }
  $('rotateLeft').onclick=()=>rotateSelection(-15);$('rotateRight').onclick=()=>rotateSelection(15);
  $('canvasStage').addEventListener('wheel',event=>{
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();
    const wrap=$('canvasWrap'),bounds=wrap.getBoundingClientRect();
    const originX=Math.max(0,Math.min(100,(event.clientX-bounds.left)/bounds.width*100));
    const originY=Math.max(0,Math.min(100,(event.clientY-bounds.top)/bounds.height*100));
    wrap.style.transformOrigin=`${originX}% ${originY}%`;
    zoom=Math.max(.1,Math.min(8,zoom+(event.deltaY<0?.25:-.25)));applyZoom()
  },{passive:false});
  $('gridToggle').onclick=()=>{settings.grid_enabled=!settings.grid_enabled;$('gridToggle').classList.toggle('active',settings.grid_enabled);$('gridToggle').setAttribute('aria-pressed',String(settings.grid_enabled));render();save()};
  $('gridSnap').onchange=e=>{settings.grid_snap_enabled=e.target.checked;save();notify(settings.grid_snap_enabled?'Привязка к сетке включена':'Привязка выключена')};
  $('gridDiagonals').onchange=e=>{settings.grid_diagonals_enabled=e.target.checked;render();save();notify(settings.grid_diagonals_enabled?'Диагонали клеток включены':'Диагонали клеток выключены')};
  $('gridSize').onchange=e=>{settings.grid_size=Number(e.target.value);render();save()};
  $('previewQuality').onchange=e=>{settings.preview_quality=e.target.value;applyPreviewQuality();render();save()};
  $('magicTolerance').oninput=e=>{settings.magic_tolerance=Math.max(0,Math.min(255,Number(e.target.value)||0));$('magicToleranceValue').textContent=String(settings.magic_tolerance);save()};
  $('quickSelectSize').oninput=e=>{settings.quick_selection_size=Math.max(10,Math.min(200,Number(e.target.value)||48));$('quickSelectSizeValue').textContent=`${settings.quick_selection_size} px`;scheduleRender();save()};
  $('smartSplitSize').oninput=e=>{settings.smart_split_size=Math.max(4,Math.min(100,Number(e.target.value)||24));$('smartSplitSizeValue').textContent=`${settings.smart_split_size} px`;scheduleRender();save()};
  $('frameQuality').onchange=e=>{settings.frame_quality_scale=Number(e.target.value);syncFrameQualityLabel();save()};
  function syncFrameQualityLabel(){
    const scale=[1,2,3,4].includes(Number(settings.frame_quality_scale))?Number(settings.frame_quality_scale):1;
    $('frameQuality').value=String(scale);$('frameQualityValue').textContent=`${canvas.width*scale} × ${canvas.height*scale} px`
  }
  $('rotateLeft').title='Повернуть выделенные объекты влево на 15°';$('rotateRight').title='Повернуть выделенные объекты вправо на 15°';
  $('backgroundColor').onchange=e=>{snapshot();settings.background_color=e.target.value;render();save()};
  function notify(msg){const hint=$('canvasHint');hint.textContent=msg;hint.style.opacity=1;setTimeout(()=>{if(objects.length)hint.style.opacity=0;else hint.innerHTML='Выберите инструмент и начните творить <kbd>?</kbd>'},1800)}
  function exportPNG(){
    const scale=[1,2,3,4].includes(Number(settings.frame_quality_scale))?Number(settings.frame_quality_scale):1;
    const output=document.createElement('canvas');output.width=canvas.width*scale;output.height=canvas.height*scale;
    const outputContext=output.getContext('2d');outputContext.fillStyle=settings.background_color||'#fbfaf7';outputContext.fillRect(0,0,output.width,output.height);
    outputContext.scale(scale,scale);currentObjects().forEach(object=>drawShape(outputContext,object));
    const a=document.createElement('a');a.download='floxzert-scene.png';a.href=output.toDataURL('image/png');a.click()
  }
  $('exportTop').onclick=exportPNG;
  function openPngSequenceExport(){
    showManager('Пакетный экспорт кадров PNG');
    const body=$('managerBody'),form=document.createElement('form'),range=document.createElement('div'),status=document.createElement('p');
    form.className='manager-form sequence-export-form';range.className='sequence-export-range';status.className='manager-confirm';status.setAttribute('aria-live','polite');
    const addField=(labelText,name,value,max)=>{
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=labelText;input.type='number';input.name=name;input.min='1';input.max=String(max);input.value=String(value);input.required=true;
      label.appendChild(input);range.appendChild(label);return input
    };
    const start=addField('От кадра', 'start',1,frameCount),end=addField('До кадра','end',frameCount,frameCount);
    const scaleLabel=document.createElement('label'),scaleSelect=document.createElement('select');
    scaleLabel.textContent='Масштаб';scaleSelect.name='scale';
    [1,2,3,4].forEach(value=>{const option=document.createElement('option');option.value=String(value);option.textContent=`${value}×`;if(value===(Number(settings.frame_quality_scale)||1))option.selected=true;scaleSelect.appendChild(option)});
    scaleLabel.appendChild(scaleSelect);range.appendChild(scaleLabel);
    const submit=document.createElement('button');submit.type='submit';submit.textContent='Скачать ZIP';form.append(range,submit);
    form.onsubmit=async event=>{
      event.preventDefault();status.textContent='';
      const first=Number(start.value),last=Number(end.value),scale=Number(scaleSelect.value);
      if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>frameCount||![1,2,3,4].includes(scale)){
        showManagerError(`Укажите диапазон от 1 до ${frameCount} и масштаб от 1× до 4×`);return
      }
      const count=last-first+1,outputWidth=canvas.width*scale,outputHeight=canvas.height*scale,estimatedBytes=outputWidth*outputHeight*4*count;
      if(outputWidth>32767||outputHeight>32767){
        showManagerError('Размер кадра превышает предел canvas-браузера. Уменьшите масштаб экспорта.');return
      }
      if(estimatedBytes>128*1024*1024){
        showManagerError(`Диапазон требует примерно ${Math.ceil(estimatedBytes/1024/1024)} МиБ памяти; ограничение — 128 МиБ. Уменьшите диапазон или масштаб.`);return
      }
      submit.disabled=true;
      try{
        const entries=[],digits=Math.max(4,String(frameCount).length);
        for(let frame=first;frame<=last;frame++){
          status.textContent=`Рендер кадра ${frame-first+1} из ${count}…`;
          const output=document.createElement('canvas');output.width=canvas.width*scale;output.height=canvas.height*scale;
          const context=output.getContext('2d');
          if(!context)throw new Error('Не удалось создать контекст рендеринга');
          context.fillStyle=settings.background_color||'#fbfaf7';context.fillRect(0,0,output.width,output.height);
          context.scale(scale,scale);
          renderFrameObjects(context,currentObjects(frame),null,false,'normal',1,'',frame);
          const blob=await new Promise((resolve,reject)=>output.toBlob(result=>result?resolve(result):reject(new Error(`Не удалось закодировать PNG для кадра ${frame}`)),'image/png'));
          entries.push({name:`frame-${String(frame).padStart(digits,'0')}.png`,data:new Uint8Array(await blob.arrayBuffer())});
          output.width=1;output.height=1;
          await new Promise(resolve=>setTimeout(resolve,0))
        }
        status.textContent='Создание ZIP-архива…';
        const archive=FloxZipArchive.createStoredZip(entries),url=URL.createObjectURL(new Blob([archive],{type:'application/zip'}));
        const link=document.createElement('a');link.href=url;link.download=`floxzert-frames-${String(first).padStart(digits,'0')}-${String(last).padStart(digits,'0')}.zip`;
        document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
        $('managerModal').classList.add('hidden');notify(`Экспортировано кадров: ${count}`)
      }catch(error){
        showManagerError(error.message);console.error('PNG sequence export failed',error);submit.disabled=false;status.textContent='Экспорт не завершён.'
      }
    };
    body.append(form,status);
    const note=document.createElement('small');note.className='sequence-export-note';note.textContent='Кадры рендерятся без onion skin и сетки. Расчётный объём ограничен 128 МиБ.';form.appendChild(note)
  }
  $('exportPngSequence').onclick=openPngSequenceExport;
  async function exportAudioMix(){
    const button=$('exportAudioMix'),clips=objects.filter(object=>object.type==='audio');
    if(!clips.length){notify('В проекте нет аудиоклипов для сведения');return}
    if(clips.length>MAX_AUDIO_EXPORT_CLIPS){notify(`Экспорт поддерживает не более ${MAX_AUDIO_EXPORT_CLIPS} аудиоклипов за раз`);return}
    const fps=Math.max(1,Math.min(240,Number(settings.timeline_fps)||12));
    const lastFrame=Math.max(frameCount,...clips.map(clip=>clip.frame+Math.max(1,Number(clip.durationFrames)||1)-1));
    const durationSeconds=lastFrame/fps;
    if(durationSeconds>MAX_AUDIO_EXPORT_SECONDS){notify(`Экспорт WAV ограничен ${MAX_AUDIO_EXPORT_SECONDS} секундами`);return}
    const AudioContextType=window.AudioContext||window.webkitAudioContext;
    const OfflineAudioContextType=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    if(!AudioContextType||!OfflineAudioContextType){notify('Этот браузер не поддерживает сведение аудио в WAV');return}
    button.disabled=true;
    let decoder;
    try{
      decoder=new AudioContextType();
      const buffers=new Map();
      let sourceBytes=0,decodedBytes=0;
      for(let index=0;index<clips.length;index++){
        const clip=clips[index];
        if(typeof clip.src!=='string'||!clip.src.startsWith('data:audio/'))throw new Error(`Клип «${clip.name||clip.id}» не содержит встроенный аудиофайл`);
        if(!buffers.has(clip.src)){
          if(clip.src.length>MAX_AUDIO_EXPORT_SOURCE_BYTES*4/3+2048)throw new Error('Исходные аудиофайлы превышают лимит 64 МиБ');
          const response=await fetch(clip.src);
          if(!response.ok)throw new Error(`Не удалось прочитать аудиоклип «${clip.name||clip.id}»`);
          const encoded=await response.arrayBuffer();
          sourceBytes+=encoded.byteLength;
          if(sourceBytes>MAX_AUDIO_EXPORT_SOURCE_BYTES)throw new Error('Исходные аудиофайлы превышают лимит 64 МиБ');
          const decoded=await decoder.decodeAudioData(encoded);
          decodedBytes+=decoded.length*decoded.numberOfChannels*Float32Array.BYTES_PER_ELEMENT;
          if(decodedBytes>MAX_AUDIO_EXPORT_DECODED_BYTES)throw new Error('Декодированное аудио превышает лимит памяти 64 МиБ');
          buffers.set(clip.src,decoded)
        }
        notify(`Подготовка аудио ${index+1}/${clips.length}…`)
      }
      if(decoder.state!=='closed')await decoder.close();
      const sampleCount=Math.ceil(durationSeconds*AUDIO_EXPORT_SAMPLE_RATE);
      const output=new OfflineAudioContextType(2,sampleCount,AUDIO_EXPORT_SAMPLE_RATE);
      let automationPoints=0;
      for(const clip of clips){
        const audio=buffers.get(clip.src),startTime=(clip.frame-1)/fps;
        const clipDuration=Math.min((Number(clip.durationFrames)||1)/fps,audio.duration,durationSeconds-startTime);
        if(clipDuration<=0)continue;
        const pointCount=Math.min(Number(clip.durationFrames)||1,Math.ceil(clipDuration*fps));
        automationPoints+=pointCount;
        if(automationPoints>MAX_AUDIO_EXPORT_AUTOMATION_POINTS)throw new Error('Слишком много точек автоматизации громкости для одного экспорта');
        const source=output.createBufferSource(),gain=output.createGain();
        source.buffer=audio;source.connect(gain);gain.connect(output.destination);
        gain.gain.setValueAtTime(FloxMediaAudio.effectiveVolumeAtFrame(clip,clip.frame)/100,startTime);
        for(let offset=1;offset<pointCount;offset++){
          const time=startTime+offset/fps;
          if(time>=startTime+clipDuration)break;
          gain.gain.linearRampToValueAtTime(FloxMediaAudio.effectiveVolumeAtFrame(clip,clip.frame+offset)/100,time)
        }
        source.start(startTime,0,clipDuration)
      }
      notify('Сведение аудиодорожек…');
      const rendered=await output.startRendering();
      const wav=FloxMediaAudio.encodeWav(rendered),url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
      const projectFileName=$('projectSwitcher').childNodes[0].textContent.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').slice(0,100)||'floxzert';
      const link=document.createElement('a');link.href=url;link.download=`${projectFileName}-audio-mix.wav`;
      document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      notify(`WAV экспортирован: ${clips.length} клипов, ${durationSeconds.toFixed(2).replace('.',',')} с`)
    }catch(error){
      console.error('Audio mix export failed',error);
      notify(`Не удалось экспортировать WAV: ${error.message}`)
    }finally{
      if(decoder&&decoder.state!=='closed'){
        try{await decoder.close()}catch(error){console.warn('Could not close the temporary audio decoder',error)}
      }
      button.disabled=false
    }
  }
  $('exportAudioMix').onclick=exportAudioMix;
  async function exportAnimationWebM(){
    const button=$('exportAnimationWebM'),fps=Math.max(1,Math.min(60,Number(settings.timeline_fps)||12));
    const durationSeconds=frameCount/fps;
    if(durationSeconds>MAX_VIDEO_EXPORT_SECONDS){notify(`Экспорт WebM ограничен ${MAX_VIDEO_EXPORT_SECONDS} секундами`);return}
    if(canvas.width*canvas.height>MAX_VIDEO_EXPORT_PIXELS){notify('Для WebM уменьшите холст до 16 мегапикселей или меньше');return}
    if(!window.MediaRecorder||typeof document.createElement('canvas').captureStream!=='function'){
      notify('Этот браузер не поддерживает запись анимации в WebM');return
    }
    if(typeof MediaRecorder.isTypeSupported!=='function'){
      notify('Браузер не сообщает о поддерживаемых кодеках WebM');return
    }
    const mimeType=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
    if(!mimeType){notify('В браузере нет поддерживаемого кодека WebM');return}
    button.disabled=true;
    const originalLabel=button.textContent,output=document.createElement('canvas');
    let stream=null,recorder=null;
    try{
      output.width=canvas.width;output.height=canvas.height;
      const context=output.getContext('2d');
      if(!context)throw new Error('Не удалось создать холст видеорендеринга');
      const frameInterval=1000/fps,chunks=[];
      stream=output.captureStream(fps);
      recorder=new MediaRecorder(stream,{mimeType});
      const stopped=new Promise((resolve,reject)=>{
        recorder.ondataavailable=event=>{if(event.data&&event.data.size)chunks.push(event.data)};
        recorder.onstop=resolve;
        recorder.onerror=event=>reject(event.error||new Error('Ошибка записи WebM'));
      });
      stopped.catch(()=>{});
      recorder.start(250);
      for(let frame=1;frame<=frameCount;frame++){
        const started=performance.now();
        context.fillStyle=settings.background_color||'#fbfaf7';
        context.fillRect(0,0,output.width,output.height);
        const visibleObjects=currentObjects(frame).filter(object=>object.type!=='audio'&&object.type!=='video');
        renderFrameObjects(context,visibleObjects,null,false,'normal',1,'',frame);
        await new Promise(resolve=>requestAnimationFrame(resolve));
        button.textContent=`WebM ${Math.round(frame/frameCount*100)}%`;
        const remaining=frameInterval-(performance.now()-started);
        if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining))
      }
      recorder.stop();
      await stopped;
      if(!chunks.length)throw new Error('Видеокодер не вернул данные');
      const blob=new Blob(chunks,{type:mimeType});
      if(!blob.size)throw new Error('Создан пустой WebM-файл');
      const url=URL.createObjectURL(blob);
      const projectFileName=$('projectSwitcher').childNodes[0].textContent.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').slice(0,100)||'floxzert';
      const link=document.createElement('a');link.href=url;link.download=`${projectFileName}-animation.webm`;
      document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      notify(`WebM экспортирован: ${frameCount} кадров, ${fps} FPS. Медиа-клипы и звук экспортируйте отдельно.`)
    }catch(error){
      if(recorder&&recorder.state!=='inactive'){
        try{recorder.stop()}catch(stopError){console.warn('Could not stop the failed WebM recording',stopError)}
      }
      console.error('WebM animation export failed',error);
      notify(`Не удалось экспортировать WebM: ${error.message}`)
    }finally{
      if(stream)stream.getTracks().forEach(track=>track.stop());
      output.width=1;output.height=1;
      button.textContent=originalLabel;button.disabled=false
    }
  }
  $('exportAnimationWebM').onclick=exportAnimationWebM;
  $('downloadProject').onclick=async()=>{
    if(!window.floxDesktop?.saveProject){notify('Сохранение .flosk доступно только в установленном приложении для ПК');return}
    const data=projectData(),content=JSON.stringify({format:'FLOSK',format_version:1,project:data},null,2)+'\n';
    try{
      const result=await window.floxDesktop.saveProject({name:data.name,content});
      if(!result.canceled)notify(`Проект сохранён: ${result.filePath}`)
    }catch(error){notify(`Не удалось сохранить .flosk: ${error.message}`);console.error('Desktop project save failed',error)}
  };
  $('importImageButton').onclick=()=>$('imageImport').click();
  async function importProjectContent(content){
    try{
      let parsed;try{parsed=JSON.parse(content)}catch(error){throw new Error('Файл не содержит корректный JSON')}
      const data=normalizeProjectFile(parsed);
      if(apiReady){
        await flushSave();
        const response=await fetch('/api/projects/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data})}),project=await response.json();
        if(!response.ok)throw new Error(project.error||`HTTP ${response.status}`);
        currentProjectId=project.id;currentProjectRole='owner';projectRevision=project.revision;projectDirty=false;saveBlocked=false;applyProjectData(project.data);localStorage.setItem('floxzert-project-id',currentProjectId);
      }else{
        snapshot();applyProjectData(data);projectDirty=true;
      }
      localStorage.setItem('floxzert-project',JSON.stringify(projectData()));history=[];redoStack=[];
      updateSaveStatus('Проект импортирован');renderLayers();renderTimeline();render();notify('Проект импортирован');
    }catch(error){notify(error.message);console.error('Project import failed',error)}
  }
  window.floxDesktop?.onOpenProject(project=>{
    if(!project||typeof project.content!=='string'){notify('Приложение получило пустой файл проекта');return}
    void importProjectContent(project.content)
  });
  function fitsLocalMediaProject(item){
    try{
      const serialized=JSON.stringify({...projectData(),objects:[...objects,item]});
      let characters='floxzert-project'.length+serialized.length;
      for(let index=0;index<localStorage.length;index++){
        const key=localStorage.key(index);
        if(key&&key!=='floxzert-project')characters+=key.length+(localStorage.getItem(key)||'').length
      }
      return characters*2<=4*1024*1024
    }catch(error){
      console.warn('Could not estimate local media storage usage',error);return false
    }
  }
  $('imageImport').onchange=e=>{
    const file=e.target.files[0];if(!file)return;
    const reader=new FileReader(),mediaType=file.type.toLowerCase(),isProject=/\.(flosk|flox|json)$/i.test(file.name)||mediaType==='application/json';
    reader.onerror=()=>notify('Не удалось прочитать файл');
    if(isProject){
      reader.onload=()=>void importProjectContent(reader.result);
      reader.readAsText(file);e.target.value='';return;
    }
    if(mediaType.startsWith('audio/')||mediaType.startsWith('video/')){
      const isAudio=mediaType.startsWith('audio/');
      const supportedType=isAudio
        ?/^audio\/(?:mpeg|ogg|wav|x-wav|webm|mp4|aac|flac|x-m4a)$/.test(mediaType)
        :/^video\/(?:mp4|webm|ogg|quicktime|mpeg|x-matroska)$/.test(mediaType);
      if(!supportedType){notify(`Формат ${file.type||'неизвестен'} не поддерживается для предпросмотра`);e.target.value='';return}
      if(file.size>35*1024*1024){notify('Размер аудио- или видеофайла не должен превышать 35 МиБ');e.target.value='';return}
      reader.onload=()=>{
        if(typeof reader.result!=='string'||reader.result.length>50000000){notify('Медиафайл слишком велик для сохранения в проекте');return}
        const w=isAudio?360:480,h=isAudio?72:270;
        const item={id:crypto.randomUUID(),type:isAudio?'audio':'video',src:reader.result,name:file.name,x:(canvas.width-w)/2,y:(canvas.height-h)/2,x2:(canvas.width+w)/2,y2:(canvas.height+h)/2,opacity:100,layer:activeLayer,frame:currentFrame,durationFrames:1,audioVolume:100};
        if(!apiReady&&!fitsLocalMediaProject(item)){notify('Локальное хранилище браузера не вместит проект с этим медиафайлом; подключите сервер или используйте файл меньшего размера');return}
        snapshot();
        objects.push(item);selectedIds=new Set([item.id]);selectedId=item.id;finishChange();ensureTimelineMediaPlayer(item);notify(isAudio?'Аудиодорожка импортирована':'Видео импортировано')
      };
      reader.readAsDataURL(file);e.target.value='';return
    }
    reader.onload=()=>{const image=new Image();image.onerror=()=>notify('Не удалось открыть изображение');image.onload=()=>{snapshot();const scale=Math.min(1,canvas.width/image.width,canvas.height/image.height);const w=image.width*scale,h=image.height*scale;const src=reader.result;imageCache.set(src,image);const item={id:crypto.randomUUID(),type:'image',src,x:(canvas.width-w)/2,y:(canvas.height-h)/2,x2:(canvas.width+w)/2,y2:(canvas.height+h)/2,opacity:100,layer:activeLayer,frame:currentFrame};objects.push(item);selectedIds=new Set([item.id]);selectedId=item.id;finishChange()};image.src=reader.result};reader.readAsDataURL(file);e.target.value='';
  };
  $('settingsButton').onclick=()=>$('settingsModal').classList.remove('hidden');$('closeSettings').onclick=$('doneSettings').onclick=()=>$('settingsModal').classList.add('hidden');
  function supportDiagnostic(){
    const profile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    return {
      app:'FloxZert Studio', version:'0.1.0', userAgent:navigator.userAgent,
      platform:navigator.platform, language:navigator.language,
      online:navigator.onLine, apiReady, currentProjectId,
      canvas:{width:canvas.width,height:canvas.height}, frameCount,
      objectCount:objects.length, layerCount:layers.length,
      profile:{language:profile?.language||null,plan:profile?.plan||'guest',consent:Boolean(profile?.consent)}
    };
  }
  function renderSupportDiagnostic(){
    if($('supportDiagnostic'))$('supportDiagnostic').textContent=JSON.stringify(supportDiagnostic(),null,2);
  }
  function openSupport(tab='faq'){
    $('supportModal').classList.remove('hidden');
    document.querySelectorAll('[data-support-tab]').forEach(button=>button.classList.toggle('selected',button.dataset.supportTab===tab));
    document.querySelectorAll('[data-support-view]').forEach(view=>view.classList.toggle('hidden',view.dataset.supportView!==tab));
    renderSupportDiagnostic();
    if(tab==='tickets')renderSupportTickets();
  }
  $('openSupport').onclick=()=>openSupport();
  $('closeSupport').onclick=()=>$('supportModal').classList.add('hidden');
  $('supportModal').addEventListener('pointerdown',event=>{if(event.target===$('supportModal'))$('supportModal').classList.add('hidden')});
  document.querySelectorAll('[data-support-tab]').forEach(button=>button.onclick=()=>openSupport(button.dataset.supportTab));
  $('copySupportDiagnostic').onclick=async()=>{
    try{await navigator.clipboard.writeText(JSON.stringify(supportDiagnostic(),null,2));notify('Диагностика скопирована')}catch(error){notify('Не удалось получить доступ к буферу обмена')}
  };
  $('supportForm').onsubmit=async event=>{
    event.preventDefault();
    if(!apiReady){$('supportTicketResult').textContent='Отправка обращений не подключена к этому сайту. Напишите на pycode.support@gmail.com';$('supportTicketResult').className='support-ticket-result error';return}
    const submit=event.submitter||$('supportForm').querySelector('[type="submit"]');
    submit.disabled=true;
    const payload={
      name:$('supportName').value.trim(),
      category:$('supportCategory').value,subject:$('supportSubject').value.trim(),
      message:$('supportMessage').value.trim(),
      diagnostic:$('supportIncludeDiagnostic').checked?supportDiagnostic():{}
    };
    try{
      const response=await fetch('/api/support/tickets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      const ticketId=result.ticket.id.slice(0,8),recipient='pycode.support@gmail.com';
      const mailSubject=encodeURIComponent(payload.subject),mailBody=encodeURIComponent(`Имя: ${payload.name||'Пользователь FloxZert'}\nКатегория: ${payload.category}\nОбращение: ${ticketId}\n\n${payload.message}`);
      const mailLink=document.createElement('a');mailLink.href=`mailto:${recipient}?subject=${mailSubject}&body=${mailBody}`;mailLink.textContent=`Подготовить письмо на ${recipient}`;
      $('supportTicketResult').replaceChildren(document.createTextNode(`Обращение ${ticketId} сохранено в приложении. `),mailLink);
      $('supportTicketResult').className='support-ticket-result success';
      $('supportForm').reset();$('supportIncludeDiagnostic').checked=true;renderSupportTickets();
    }catch(error){$('supportTicketResult').textContent=`Не удалось создать обращение: ${error.message}`;$('supportTicketResult').className='support-ticket-result error'}
    finally{submit.disabled=false}
  };
  async function renderSupportTickets(){
    if(!apiReady){$('supportTicketList').textContent='Просмотр обращений требует отдельно размещённого API';return}
    try{
      const response=await fetch('/api/support/tickets');const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      if(!result.tickets.length){$('supportTicketList').textContent='Обращений пока нет';return}
      $('supportTicketList').replaceChildren();
      result.tickets.forEach(ticket=>{
        const row=document.createElement('article');row.className='support-ticket';
        const title=document.createElement('b');title.textContent=ticket.subject;
        const meta=document.createElement('small');meta.textContent=`${ticket.category} · ${ticket.status} · ${ticket.created_at}`;
        row.append(title,meta);$('supportTicketList').appendChild(row);
      });
    }catch(error){$('supportTicketList').textContent=`Не удалось загрузить обращения: ${error.message}`}
  }
  $('refreshSupportTickets').onclick=renderSupportTickets;
  function openSocial(tab='projects'){
    $('socialModal').classList.remove('hidden');
    document.querySelectorAll('[data-social-tab]').forEach(button=>button.classList.toggle('selected',button.dataset.socialTab===tab));
    document.querySelectorAll('[data-social-view]').forEach(view=>view.classList.toggle('hidden',view.dataset.socialView!==tab));
    if(tab==='projects')renderSocialProjects();
    if(tab==='friends')renderFriends();
    if(tab==='toolbox')renderSharedToolbox();
    if(tab==='forum')renderForumTopics();
  }
  function forumDate(value){
    const date=new Date(value);
    return Number.isNaN(date.getTime())?'':date.toLocaleString()
  }
  async function forumRequest(path,init){
    if(!cloudApiBase)throw new Error('Форум доступен только в облачной версии после входа в аккаунт');
    const response=await fetch(path,init),result=await response.json();
    if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
    return result
  }
  async function renderForumTopics(){
    const list=$('forumTopicList'),status=$('forumStatus');
    if(!settings.features[COMMUNITY_FORUM_FEATURE_ID]){
      status.textContent='Форум выключен. Включите «Форум сообщества» в Настройки → Дополнительные функции.';
      $('newForumTopic').disabled=true;list.replaceChildren();return
    }
    if(!cloudApiBase){
      status.textContent='Форум доступен во встроенной облачной версии после входа в аккаунт.';
      $('newForumTopic').disabled=true;list.replaceChildren();return
    }
    if(!localStorage.getItem('floxzert-cloud-token')){
      status.textContent='Войдите в аккаунт, чтобы читать и публиковать темы.';
      $('newForumTopic').disabled=true;list.replaceChildren();void ensureMultiplayerIdentity();return
    }
    $('newForumTopic').disabled=false;
    status.textContent='Загружаем темы…';
    try{
      await ensureMultiplayerIdentity();
      const result=await forumRequest('/api/multiplayer/forum/topics');
      list.replaceChildren();
      status.textContent=`Темы сообщества · ${result.topics.length}`;
      if(!result.topics.length){list.textContent='Тем пока нет. Создайте первую тему.';return}
      result.topics.forEach(topic=>{
        const card=document.createElement('article');card.className='forum-topic';card.tabIndex=0;
        const title=document.createElement('h4');title.textContent=topic.title;
        const meta=document.createElement('small');meta.textContent=`${topic.author} · ${forumDate(topic.updated_at)} · ${topic.reply_count} ответов`;
        const excerpt=document.createElement('p');excerpt.textContent=topic.body.length>240?`${topic.body.slice(0,240)}…`:topic.body;
        card.append(title,meta,excerpt);
        const open=()=>void openForumTopic(topic.id,topic.title);
        card.addEventListener('click',open);
        card.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open()}});
        list.appendChild(card);
      });
    }catch(error){status.textContent=`Не удалось загрузить форум: ${error.message}`;list.replaceChildren()}
  }
  async function openForumTopic(topicId,title){
    currentForumTopicId=topicId;
    $('forumThreadTitle').textContent=title;
    $('forumTopicList').classList.add('hidden');
    $('forumThread').classList.remove('hidden');
    await renderForumReplies()
  }
  async function renderForumReplies(){
    if(!currentForumTopicId)return;
    const list=$('forumReplyList');list.textContent='Загружаем сообщения…';
    try{
      const result=await forumRequest(`/api/multiplayer/forum/topics/${encodeURIComponent(currentForumTopicId)}/replies`);
      list.replaceChildren();
      result.replies.forEach(reply=>{
        const card=document.createElement('article');card.className='forum-post';
        const author=document.createElement('strong');author.textContent=reply.author;
        const date=document.createElement('time');date.textContent=forumDate(reply.created_at);
        const body=document.createElement('p');body.textContent=reply.body;
        card.append(author,date,body);list.appendChild(card);
      });
      if(!result.replies.length)list.textContent='В этой теме пока нет сообщений.';
    }catch(error){list.textContent=`Не удалось загрузить ответы: ${error.message}`}
  }
  $('newForumTopic').onclick=()=>{
    $('forumTopicForm').classList.remove('hidden');$('forumTopicTitle').focus()
  };
  $('cancelForumTopic').onclick=()=>{$('forumTopicForm').reset();$('forumTopicForm').classList.add('hidden')};
  $('forumTopicForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget,submit=form.querySelector('[type="submit"]');submit.disabled=true;
    try{
      const result=await forumRequest('/api/multiplayer/forum/topics',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({title:$('forumTopicTitle').value,body:$('forumTopicBody').value})
      });
      form.reset();form.classList.add('hidden');
      await renderForumTopics();await openForumTopic(result.topic.id,result.topic.title);
    }catch(error){$('forumStatus').textContent=`Не удалось опубликовать тему: ${error.message}`}
    finally{submit.disabled=false}
  };
  $('forumBackToTopics').onclick=()=>{
    currentForumTopicId='';$('forumThread').classList.add('hidden');$('forumTopicList').classList.remove('hidden');renderForumTopics()
  };
  $('forumReplyForm').onsubmit=async event=>{
    event.preventDefault();
    if(!currentForumTopicId)return;
    const form=event.currentTarget,submit=form.querySelector('[type="submit"]');submit.disabled=true;
    try{
      await forumRequest('/api/multiplayer/forum/replies',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({topic_id:currentForumTopicId,body:$('forumReplyBody').value})
      });
      form.reset();await renderForumReplies();await renderForumTopics();
      $('forumTopicList').classList.add('hidden');$('forumThread').classList.remove('hidden');
    }catch(error){$('forumStatus').textContent=`Не удалось отправить ответ: ${error.message}`}
    finally{submit.disabled=false}
  };
  function socialCard(title,detail,actionLabel,onAction){
    const card=document.createElement('article');card.className='social-card';
    const copy=document.createElement('div');copy.className='social-card-copy';
    const name=document.createElement('b');name.textContent=title;
    const meta=document.createElement('small');meta.textContent=detail;copy.append(name,meta);
    card.append(copy);
    if(actionLabel&&onAction){const button=document.createElement('button');button.type='button';button.textContent=actionLabel;button.onclick=onAction;card.append(button)}
    return card;
  }
  async function ensureMultiplayerIdentity(){
    if(multiplayerUserId)return multiplayerUserId;
    if(cloudApiBase){
      if(!localStorage.getItem('floxzert-cloud-token')){
        notify('Войдите в аккаунт, чтобы открыть друзей и общие проекты');
        $('settingsModal').classList.remove('hidden');
        document.querySelector('[data-settings-tab="account"]').click();
        return null
      }
      try{
        const response=await fetch('/api/auth/me');
        const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
        if(!result.user?.id)throw new Error('Сервер не вернул пользователя аккаунта');
        multiplayerUserId=result.user.id;
        localStorage.setItem('floxzert-account',JSON.stringify(result.user));
        return multiplayerUserId
      }catch(error){notify(error.message);return null}
    }
    const profile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    if(!profile?.email){notify('Сначала сохраните email в локальном профиле');return null}
    try{
      const response=await fetch('/api/multiplayer/identity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:profile.email,name:profile.name||'',plan:profile.plan||'free'})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      multiplayerUserId=result.user.id;return multiplayerUserId;
    }catch(error){notify(error.message);return null}
  }
  async function renderSocialProjects(){
    const list=$('socialProjectList');if(!apiReady){list.textContent=cloudApiBase?'Войдите в аккаунт, чтобы загрузить облачные проекты':'Командные проекты требуют настроенного облачного API';return}
    const userId=await ensureMultiplayerIdentity();if(!userId)return;
    try{
      const response=cloudApiBase
        ?await fetch('/api/multiplayer/projects')
        :await fetch('/api/multiplayer/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:userId})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      list.replaceChildren();
      if(!result.projects.length){list.textContent='Проектов пока нет';return}
      result.projects.forEach(project=>{
        const roleNames={owner:'владелец',editor:'редактор',viewer:'только просмотр'};
        const card=socialCard(project.name,`${roleNames[project.role]||project.role} · ревизия ${project.revision} · ${project.updated_at}`,'Открыть',async()=>{
          try{await loadProject(project.id);$('socialModal').classList.add('hidden')}catch(error){notify(error.message)}
        });
        if(project.role==='owner'){
          const share=document.createElement('button');share.type='button';share.textContent='Поделиться';
          share.onclick=async()=>{
            const email=prompt('Email участника проекта:','');if(!email||!email.trim())return;
            const role=confirm('Разрешить редактирование? Нажмите Cancel для режима только чтения.')?'editor':'viewer';
            try{
              const payload={project_id:project.id,email:email.trim(),role};
              if(!cloudApiBase)payload.owner_id=userId;
              const response=await fetch('/api/multiplayer/projects/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
              const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
              notify(`Проект открыт для ${result.member.name}: ${role}`);
            }catch(error){notify(error.message)}
          };
          card.append(share);
        }
        list.append(card);
      });
    }catch(error){list.textContent=`Не удалось загрузить проекты: ${error.message}`}
  }
  async function renderFriends(){
    const list=$('friendList');if(!apiReady){list.textContent=cloudApiBase?'Войдите в аккаунт, чтобы загрузить друзей':'Список друзей требует настроенного облачного API';return}
    const userId=await ensureMultiplayerIdentity();if(!userId)return;
    try{
      const response=cloudApiBase
        ?await fetch('/api/multiplayer/friends')
        :await fetch('/api/multiplayer/friends',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:userId})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      list.replaceChildren();
      if(!result.friends.length){list.textContent='Друзей пока нет';return}
      result.friends.forEach(friend=>{
        const isIncoming=friend.status==='pending'&&friend.addressee_id===userId&&friend.requester_id!==userId;
        const isOutgoing=friend.status==='pending'&&friend.requester_id===userId;
        let card;
        if(isIncoming){
          card=socialCard(friend.name,`${friend.email} · запрос в друзья`,'Принять',async event=>{
            const acceptButton=event.currentTarget;acceptButton.disabled=true;
            try{
              const payload={requester_id:friend.requester_id,accept:true};
              if(!cloudApiBase)payload.user_id=userId;
              const response=await fetch('/api/multiplayer/friends/respond',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
              const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
              renderFriends()
            }catch(error){acceptButton.disabled=false;notify(error.message)}
          });
        }else{
          const status=friend.status==='accepted'?(friend.online?'онлайн':'офлайн'):isOutgoing?'ожидает ответа':friend.status;
          card=socialCard(friend.name,`${friend.email} · ${status}`,null,null)
        }
        list.append(card);
      });
    }catch(error){list.textContent=`Не удалось загрузить друзей: ${error.message}`}
  }
  $('sendFriendRequest').onclick=async()=>{
    const email=$('friendEmail').value.trim();const userId=await ensureMultiplayerIdentity();if(!userId||!email)return;
    try{
      const payload={email};if(!cloudApiBase)payload.requester_id=userId;
      const response=await fetch('/api/multiplayer/friends/request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('friendEmail').value='';notify(result.friend.status==='accepted'?`${result.friend.name} уже ваш друг`:`Запрос отправлен: ${result.friend.name}`);renderFriends();
    }catch(error){notify(error.message)}
  };
  async function renderSharedToolbox(){
    const list=$('toolboxList');if(!apiReady){list.textContent=cloudApiBase?'Войдите в аккаунт, чтобы загрузить общий тулбокс':'Общий тулбокс требует настроенного облачного API';return}
    const userId=await ensureMultiplayerIdentity();if(!userId)return;
    try{
      const response=cloudApiBase?await fetch('/api/multiplayer/toolbox')
        :await fetch(`/api/multiplayer/toolbox?owner=${encodeURIComponent(userId)}`);
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      list.replaceChildren();
      if(!result.items.length){list.textContent='Тулбокс пуст';return}
      result.items.forEach(item=>{
        const ownerDetail=item.owner_id===userId?'ваша деталь':`от ${item.owner_name||'друга'}`;
        const card=socialCard(item.name,`${item.category} · ${ownerDetail} · ${item.updated_at}`,null,null);
        const add=document.createElement('button');add.type='button';add.textContent='На холст';
        add.onclick=event=>{
          const source=item.data?.objects;
          if(!Array.isArray(source)||!source.length){notify('В тулбоксе нет объектов для вставки');return}
          try{
            const copies=source.map(object=>{
              const clone=refreshObjectIds(JSON.parse(JSON.stringify(object)));
              setObjectLayerAndFrame(clone,activeLayer,currentFrame);translateObjectGeometry(clone,18,18);return clone
            });
            snapshot();objects.push(...copies);selectedIds=new Set(copies.map(object=>object.id));selectedId=copies[0].id;
            finishChange();notify(`Деталь добавлена на холст: ${item.name}`);
          }catch(error){notify(`Не удалось вставить деталь: ${error.message}`)}
        };
        card.append(add);
        if(item.owner_id===userId){
          const remove=document.createElement('button');remove.type='button';remove.textContent='Удалить';
          remove.onclick=async()=>{if(!confirm(`Удалить «${item.name}» из тулбокса?`))return;remove.disabled=true;try{
            const payload={item_id:item.id};if(!cloudApiBase)payload.owner_id=userId;
            const response=await fetch('/api/multiplayer/toolbox/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
            const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
            renderSharedToolbox()
          }catch(error){remove.disabled=false;notify(error.message)}};
          card.append(remove)
        }
        list.append(card);
      });
    }catch(error){list.textContent=`Не удалось загрузить тулбокс: ${error.message}`}
  }
  $('addToolboxFromSelection').onclick=async()=>{
    const selection=currentSelection();if(!selection.length){notify('Сначала выделите объект для тулбокса');return}
    const userId=await ensureMultiplayerIdentity();if(!userId)return;
    const name=prompt('Название детали тулбокса:',selection.length===1?(selection[0].name||selection[0].type||'Деталь'):'Набор деталей');
    if(!name||!name.trim())return;
    const data=selection.map(object=>JSON.parse(JSON.stringify(object)));
    try{
      const payload={name:name.trim(),category:'object',data:{objects:data}};if(!cloudApiBase)payload.owner_id=userId;
      const response=await fetch('/api/multiplayer/toolbox',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      notify(`Деталь сохранена в общий тулбокс: ${result.item.name}`);renderSharedToolbox();
    }catch(error){notify(error.message)}
  };
  $('socialNewProject').onclick=async()=>{
    if(!apiReady){notify('Создание облачных проектов требует отдельно размещённого API; текущий проект сохраняется в браузере');return}
    const userId=await ensureMultiplayerIdentity();if(!userId)return;
    const name=prompt('Название проекта:','Новый проект');if(!name||!name.trim())return;
    try{
      const payload={name:name.trim()};if(!cloudApiBase)payload.owner_id=userId;
      const response=await fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      await loadProject(result.id);$('socialModal').classList.add('hidden');
    }catch(error){notify(error.message)}
  };
  $('openSocial').onclick=()=>openSocial();$('closeSocial').onclick=()=>$('socialModal').classList.add('hidden');
  $('socialModal').addEventListener('pointerdown',event=>{if(event.target===$('socialModal'))$('socialModal').classList.add('hidden')});
  document.querySelectorAll('[data-social-tab]').forEach(button=>button.onclick=()=>openSocial(button.dataset.socialTab));
  $('mobileProperties').onclick=()=>$('propertiesView').parentElement.classList.toggle('mobile-open');
  function aiAccessAllowed(){
    if(desktopLocalAI)return true;
    try{return localStorage.getItem('floxzert-guest')==='false'&&JSON.parse(localStorage.getItem('floxzert-account')||'null')?.consent===true}
    catch(error){console.warn('AI account state could not be read',error);return false}
  }
  function updateAiAccess(){
    const allowed=aiAccessAllowed();
    $('openAssistant').disabled=!allowed;
    $('openAssistant').title=allowed?'Открыть ИИ-ассистента':'Войдите в локальный профиль, чтобы использовать ИИ';
    $('assistantPanel').classList.toggle('ai-locked',!allowed);
    $('assistantPanel').querySelectorAll('input,button,select').forEach(element=>{if(element.id!=='closeAssistant')element.disabled=!allowed});
    return allowed;
  }
  function requireAiAccess(){
    if(updateAiAccess())return true;
    $('assistantPanel').classList.add('hidden');
    $('settingsModal').classList.remove('hidden');
    document.querySelector('[data-settings-tab="account"]').click();
    notify('ИИ доступен после создания локального профиля');
    return false;
  }
  $('openAssistant').onclick=()=>{if(!requireAiAccess())return;$('settingsModal').classList.add('hidden');$('assistantPanel').classList.remove('hidden')};
  $('closeAssistant').onclick=()=>$('assistantPanel').classList.add('hidden');
  let lastAssistantPrompt='',lastAssistantAnswer='';
  let assistantConversation=[];
  $('aiSettingsToggle').onclick=()=>{
    if(!requireAiAccess())return;
    const fields=$('aiProviderFields');
    fields.classList.toggle('hidden');
    $('aiSettingsToggle').setAttribute('aria-expanded',String(!fields.classList.contains('hidden')));
  };
  function canvasContextForAI(){
    const visible=currentObjects().slice(-200);
    const context={
      width:canvas.width,height:canvas.height,frame:currentFrame,
      objects:visible.map(object=>({id:object.id,type:object.type,x:object.x,y:object.y,x2:object.x2,y2:object.y2,
        fill:object.fill,stroke:object.stroke,opacity:object.opacity,text:object.type==='text'?object.text?.slice(0,160):undefined})),
      selected:[...selectedIds].slice(0,50),
      layers:layers.filter(layer=>layer.visible).slice(0,100).map(layer=>({name:layer.name,visible:layer.visible}))
    };
    if($('aiSendCanvas').checked){
      const scale=Math.min(1,1024/canvas.width,768/canvas.height),previewCanvas=document.createElement('canvas');
      previewCanvas.width=Math.max(1,Math.round(canvas.width*scale));previewCanvas.height=Math.max(1,Math.round(canvas.height*scale));
      const previewContext=previewCanvas.getContext('2d');previewContext.scale(scale,scale);previewContext.fillStyle='#fbfaf7';previewContext.fillRect(0,0,canvas.width,canvas.height);
      currentObjects().forEach(object=>drawShape(previewContext,object));
      context.image=previewCanvas.toDataURL('image/jpeg',.58);
    }
    return context;
  }
  function applyAiActions(actions){
    if(!Array.isArray(actions)||!actions.length)return;
    const selected=currentSelection().filter(object=>!object.locked&&!layers.find(layer=>layer.id===object.layer)?.locked);
    if(actions.some(action=>['update_selected','delete_selected','duplicate_selected'].includes(action.type))&&!selected.length){
      notify('Выбери незаблокированный объект перед применением этих правок');return;
    }
    snapshot();
    for(const action of actions){
      if(action.type==='create_shape'&&['rect','roundrect','ellipse','triangle','line','star','polygon'].includes(action.shape)){
        if(!layers.find(layer=>layer.id===activeLayer)||layers.find(layer=>layer.id===activeLayer)?.locked)continue;
        const x=Math.max(0,Math.min(canvas.width-1,Number(action.x))),y=Math.max(0,Math.min(canvas.height-1,Number(action.y)));
        const width=Math.max(1,Math.min(canvas.width-x,Number(action.width))),height=Math.max(1,Math.min(canvas.height-y,Number(action.height)));
        const object={id:crypto.randomUUID(),type:action.shape,x,y,x2:x+width,y2:y+height,fill:action.fill||'#f0a36b',
          stroke:action.stroke||'#24242a',fillEnabled:action.shape!=='line',fillOpacity:Math.max(0,Math.min(100,Number(action.fillOpacity??settings.fill_opacity??100))),strokeEnabled:true,strokeOpacity:Math.max(0,Math.min(100,Number(action.strokeOpacity??settings.stroke_opacity??100))),width:Math.max(0,Math.min(100,Number(action.strokeWidth)||0)),
          opacity:Math.max(0,Math.min(100,Number(action.opacity)||100)),layer:activeLayer,frame:currentFrame};
        objects.push(object);selectedIds=new Set([object.id]);selectedId=object.id;
      }else if(action.type==='update_selected'){
        selected.forEach(object=>{
          if(/^#[0-9a-f]{6}$/i.test(action.fill||'')){object.fill=action.fill;object.fillEnabled=true}
          if(/^#[0-9a-f]{6}$/i.test(action.stroke||'')){object.stroke=action.stroke;object.strokeEnabled=true}
          if(Number.isFinite(action.fillOpacity))object.fillOpacity=Math.max(0,Math.min(100,action.fillOpacity));
          if(Number.isFinite(action.opacity))object.opacity=Math.max(0,Math.min(100,action.opacity));
          if(Number.isFinite(action.strokeOpacity))object.strokeOpacity=Math.max(0,Math.min(100,action.strokeOpacity));
          const dx=Math.max(-canvas.width,Math.min(canvas.width,Number(action.dx)||0)),dy=Math.max(-canvas.height,Math.min(canvas.height,Number(action.dy)||0));
          if(object.type==='stroke')object.points.forEach(point=>{point.x+=dx;point.y+=dy});
          else{object.x+=dx;object.y+=dy;if(object.x2!==undefined){object.x2+=dx;object.y2+=dy}}
        });
      }else if(action.type==='delete_selected'){
        const ids=new Set(selected.map(object=>object.id));objects=objects.filter(object=>!ids.has(object.id));selectedIds.clear();selectedId=null;
      }else if(action.type==='duplicate_selected'){
        const clones=selected.map(object=>{const clone=JSON.parse(JSON.stringify(object));clone.id=crypto.randomUUID();clone.frame=currentFrame;
          if(clone.type==='stroke')clone.points.forEach(point=>{point.x+=18;point.y+=18});
          else{clone.x+=18;clone.y+=18;if(clone.x2!==undefined){clone.x2+=18;clone.y2+=18}}
          return clone});
        objects.push(...clones);selectedIds=new Set(clones.map(object=>object.id));selectedId=clones[0]?.id||null;
      }
    }
    finishChange();notify('Изменения ИИ применены · отмена доступна через Ctrl+Z');
  }
  function normalizeFeatureLabel(value){
    return String(value||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-z0-9а-я]+/g,' ').trim().replace(/\s+/g,' ')
  }
  function applyFeatureTogglePrompt(prompt){
    const text=normalizeFeatureLabel(prompt);
    const actionWords=new Set(['включи','включить','включите','активируй','активировать','enable','activate','выключи','выключить','выключите','отключи','отключить','отключите','деактивируй','деактивировать','disable','deactivate']);
    const promptWords=text.split(' ');
    const enableWords=new Set(['включи','включить','включите','активируй','активировать','enable','activate']);
    const disableWords=new Set(['выключи','выключить','выключите','отключи','отключить','отключите','деактивируй','деактивировать','disable','deactivate']);
    const enable=promptWords.some(word=>enableWords.has(word));
    const disable=promptWords.some(word=>disableWords.has(word));
    if(!enable&&!disable)return null;
    if(enable&&disable)return 'За один запрос можно включить или выключить один пункт каталога.';
    const stopWords=new Set(['пожалуйста','хочу','нужно','мне','функцию','функция','функции','функциях','функций','модуль','модуля','в','из','настройках','разделе','раздела','раздел','категории','категория','дополнительные','дополнительных']);
    const query=text.split(' ').filter(word=>!actionWords.has(word)&&!stopWords.has(word)).join(' ');
    if(!query)return 'Укажи название функции из раздела «Дополнительные функции».';
    const entries=[];
    (window.FloxFeatureCatalog||[]).forEach(([category,names])=>names.forEach(name=>entries.push({id:`catalog:${category}:${name}`,name,category})));
    document.querySelectorAll('#legacyFeatureGrid input[data-feature]').forEach(input=>{
      const name=input.closest('.feature-card')?.querySelector('b')?.textContent;
      if(name)entries.push({id:input.dataset.feature,name,category:'Дополнительные функции',legacyInput:input});
    });
    const categories=[...new Set(entries.map(entry=>normalizeFeatureLabel(entry.category)).filter(Boolean))];
    const requestedCategories=categories.filter(category=>text.includes(category));
    const categoryWords=new Set(requestedCategories.flatMap(category=>category.split(' ')));
    const featureQuery=query.split(' ').filter(word=>!categoryWords.has(word)).join(' ');
    const matches=entries.filter(entry=>{
      const name=normalizeFeatureLabel(entry.name);
      const category=normalizeFeatureLabel(entry.category);
      if(requestedCategories.length&&!requestedCategories.includes(category))return false;
      return featureQuery&&(name===featureQuery||(featureQuery.length>=4&&(name.includes(featureQuery)||featureQuery.includes(name))));
    });
    const uniqueMatches=[...new Map(matches.map(entry=>[entry.id,entry])).values()];
    if(!uniqueMatches.length)return 'Не нашёл это название в каталоге. Укажи точную подпись функции из настроек.';
    if(uniqueMatches.length>1)return `Уточни функцию и категорию: ${uniqueMatches.slice(0,5).map(entry=>`«${entry.name}» (${entry.category})`).join('; ')}${uniqueMatches.length>5?'…':''}.`;
    const target=uniqueMatches[0],enabled=enable;
    settings.features[target.id]=enabled;
    if(target.legacyInput)target.legacyInput.checked=enabled;
    const control=[...document.querySelectorAll('#featureCatalog input[data-feature-id]')].find(input=>input.dataset.featureId===target.id);
    if(control){
      control.checked=enabled;
      const status=control.closest('.feature-card')?.querySelector('small');
      if(status)status.textContent=featureFlagStatus(target.id,enabled);
    }
    if(target.id===TEAM_SSO_FEATURE_ID)setAccountMode(accountMode);
    save();
    if(target.id===TEAM_SSO_FEATURE_ID)return `Флаг «${target.name}» ${enabled?'включён':'выключен'}. Кнопка корпоративного входа ${enabled?'доступна после настройки OIDC организацией':'скрыта'}.`;
    return `Флаг «${target.name}» ${enabled?'включён':'выключен'} и сохранён. Сам флаг не реализует модуль, если его ещё нет в приложении.`;
  }
  function localFloxZertReply(prompt,actionResult=''){
    const text=prompt.toLowerCase(),name=$('aiProviderMode').value==='flox'?'Flox':'Flox Mini';
    if(actionResult)return `Готово. ${actionResult}`;
    if(/привет|здравств|добрый день|хай/.test(text))return `Привет! Я ${name} 0.1.0.1. Напиши, что хочешь сделать или обсудить.`;
    if(/кто ты|как тебя зовут|что ты такое/.test(text))return `Я ${name} 0.1.0.1 — локальный ассистент Flox Zert.`;
    if(/что умеешь|помощь|что можешь/.test(text))return `Я ${name} могу учитывать холст, создавать базовые фигуры и предлагать правки выделенных объектов.`;
    if(/спасибо|благодар/.test(text))return 'Пожалуйста! Напиши, если понадобится ещё помощь.';
    if(/пока|до свидан/.test(text))return 'Пока! Возвращайся, когда понадобится помощь.';
    return `Я ${name} 0.1.0.1. Рисование и ИИ-сглаживание Flox работают прямо в браузере. Статический сайт можно публиковать на GitHub Pages; аккаунты и синхронизация требуют отдельного backend, а генеративный чат на статическом релизе пока не подключён.`;
  }
  $('assistantForm').onsubmit=async e=>{
    e.preventDefault();
    if(!requireAiAccess())return;
    const input=$('assistantPrompt'),q=input.value.trim();
    if(!q)return;
    const sendButton=$('assistantForm').querySelector('button');
    sendButton.disabled=true;appendMessage(q,true);lastAssistantPrompt=q;
    assistantConversation.push({role:'user',content:q});
    const s=q.toLowerCase();
    const featureAction=/сглаж|выпрям/.test(s)?null:applyFeatureTogglePrompt(q);
    let answer='',actionResult='',actions=[];
    if(featureAction){actionResult=featureAction}
    else if(s.includes('пустой ключевой кадр')){$('addBlankKeyframe').click();actionResult='Создан пустой ключевой кадр активного слоя.'}
    else if(s.includes('ключевой кадр')||s.includes('keyframe')){$('addLayerKeyframe').click();actionResult='Создан ключевой кадр активного слоя.'}
    else if(s.includes('копир')&&s.includes('кадр')){$('copyFrame').click();actionResult='Содержимое текущего кадра скопировано в следующий.'}
    else if(s.includes('новый слой')||s.includes('добав')&&s.includes('слой')){$('addLayer').click();actionResult='Создан новый слой.'}
    else if(s.includes('onion')||s.includes('луков')){$('onionButton').click();actionResult='Onion skinning переключён.'}
    else if(s.includes('размыт')){setTool('blur');actionResult='Выбран инструмент размытия. Кликни по объекту на холсте.'}
    else if(s.includes('экспорт')){exportPNG();actionResult='Выполнен экспорт сцены в PNG.'}
    else if(s.includes('очист')){snapshot();objects=objects.filter(o=>o.frame!==currentFrame);finishChange();actionResult='Текущий кадр очищен.'}
    else if(s.includes('порог')&&s.includes('дрож')){const value=Number(s.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.'));if(!Number.isFinite(value))actionResult='Укажи порог дрожания от 1 до 30 пикселей.';else{$('smoothingJitter').value=Math.max(1,Math.min(30,Math.round(value)));$('smoothingJitter').dispatchEvent(new Event('input'));actionResult=`Порог дрожания: ${$('smoothingJitter').value} px.`}}
    else if(s.includes('сглаж')||s.includes('выпрям')){if(s.includes('выключ')||s.includes('отключ'))settings.curve_smoothing='off';else if(s.includes('по кноп')||s.includes('ручн'))settings.curve_smoothing='manual';else if(s.includes('дуг'))settings.curve_smoothing='curves';else if(s.includes('прям'))settings.curve_smoothing='straight';else if(s.includes('лёгк')||s.includes('легк'))settings.curve_smoothing='light';else if(s.includes('сильн'))settings.curve_smoothing='strong';else if(s.includes('идеаль'))settings.curve_smoothing='geometry';else if(s.includes('ии')||s.includes('флокс')||s.includes('flox'))settings.curve_smoothing='flox_ai';else settings.curve_smoothing='auto';settings.curve_smoothing_enabled=settings.curve_smoothing!=='off';$('smoothingMode').value=settings.curve_smoothing;$('smoothingEnabled').checked=settings.curve_smoothing_enabled;save();actionResult=`Режим сглаживания: ${$('smoothingMode').selectedOptions[0].textContent}.`}
    if(apiReady){
      try{
        const request={prompt:q,history:assistantConversation.slice(-12),action_result:actionResult,
          canvas_context:canvasContextForAI(),max_output_tokens:Number($('aiMaxOutputTokens').value)};
        const response=await fetch('/api/ai/answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
        const result=await response.json();
        if(response.ok&&result.answer){
          answer=result.answer;actions=Array.isArray(result.actions)?result.actions:[];
          const modelName=AI_PROVIDER_NAMES[result.source]||result.source;
          const engine=result.engine?` · ${AI_PROVIDER_NAMES[result.engine]||result.engine}`:'';
          const usedTokens=result.usage?.totalTokenCount||result.usage?.output_tokens||result.usage?.completion_tokens;
          $('aiModelStatus').textContent=usedTokens?`${modelName}${engine} · ${usedTokens} токенов`:
            `${modelName}${engine} · ${['flox-mini','flox'].includes(result.source)?'локально':'расход не сообщил провайдер'}`;
        }else if(result.error){
          answer=`Не удалось получить ответ: ${result.error}`;
          $('aiModelStatus').textContent='Проверь API-ключ и настройки модели.';
        }
      }catch(error){console.error('AI request failed',error);answer='Не удалось связаться с сервером Flox Zert.';$('aiModelStatus').textContent='Сервер Flox Zert недоступен.'}
    }else answer=localFloxZertReply(q,actionResult);
    assistantConversation.push({role:'assistant',content:answer});
    lastAssistantAnswer=answer;
    appendMessage(answer,false,actions);
    input.value='';sendButton.disabled=false;input.focus();
  };
  function appendMessage(text,user,actions=[]){
    const d=document.createElement('div');d.className='assistant-message';d.textContent=text;
    if(user)d.style.cssText='margin:10px 0 10px 34px;background:#3a2d29;color:#f1c6a7';
    $('assistantMessages').appendChild(d);
    if(!user&&actions.length){
      const apply=document.createElement('button');apply.type='button';apply.className='ai-action-apply';
      apply.textContent=`Применить предложенные изменения (${actions.length})`;
      apply.onclick=()=>{if(!requireAiAccess())return;apply.disabled=true;applyAiActions(actions)};
      $('assistantMessages').appendChild(apply);
    }
    $('assistantMessages').scrollTop=$('assistantMessages').scrollHeight;
  }
  $('approveLastAssistant').onclick=async()=>{
    if(!lastAssistantPrompt||!lastAssistantAnswer){notify('Сначала задайте ассистенту команду');return}
    if(!apiReady){notify('Память и сохранение примеров ИИ требуют подключённого API или desktop-версии; сглаживание Flox работает без них');return}
    try{
      const response=await fetch('/api/ai/examples',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:lastAssistantPrompt,response:lastAssistantAnswer,approved:true})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      await aiExampleCount();
      notify('Ответ сохранён как одобренный пример локального ИИ');
    }catch(error){notify(`Не удалось сохранить пример: ${error.message}`)}
  };
  async function aiExampleCount(){
    try{const response=await fetch('/api/ai/examples');const result=await response.json();if(!response.ok)return 0;const memory=result.memory||{};$('assistantLearningStatus').textContent=`Память: ${memory.used_tokens_estimate||0} / ${memory.limit_tokens||150000} токенов · ${memory.examples||0} примеров`;return memory.examples||0}catch(error){console.warn('AI memory status unavailable',error);return 0}
  }
  function updateAiProviderFields(){
    const mode=$('aiProviderMode').value,models=AI_MODELS[mode]||AI_MODELS.floxzert;
    const modelSelect=$('aiProviderModel'),previous=modelSelect.value;
    modelSelect.replaceChildren(...models.map(model=>{const option=document.createElement('option');option.value=model;option.textContent=model;return option}));
    if(models.includes(previous))modelSelect.value=previous;
    const own=['flox-mini','flox','floxzert'].includes(mode),custom=mode==='custom';
    $('aiProviderKey').classList.toggle('hidden',own);
    $('aiProviderKey').required=!own;
    $('aiProviderEndpoint').classList.toggle('hidden',!custom);
    $('aiCustomModel').classList.toggle('hidden',!custom);
    modelSelect.classList.toggle('hidden',custom);
    $('aiFloxUseGemini').parentElement.classList.toggle('hidden',!own);
    $('aiFloxGeminiModelLabel').classList.toggle('hidden',!own);
    $('aiModelStatus').textContent=own?`${AI_PROVIDER_NAMES[mode]} работает локально; Gemini можно отдельно включить как удалённый движок.`:`Модель провайдера: ${AI_PROVIDER_NAMES[mode]}. Нужен API-ключ.`;
    $('assistantModelLabel').textContent=own?`${AI_PROVIDER_NAMES[mode]} · 0.1.0.1`:`${AI_PROVIDER_NAMES[mode]} · ${modelSelect.value||'выбери модель'}`;
  }
  let localAiStatusTimer=null;
  function setDesktopAIStatus(text){
    $('aiModelStatus').textContent=text;
    $('desktopAiStatus').textContent=text;
  }
  function setupDesktopLocalAI(){
    if(!desktopLocalAI)return;
    const modeSelect=$('aiProviderMode');
    [...modeSelect.options].forEach(option=>{if(option.value!=='flox')option.remove()});
    modeSelect.value='flox';modeSelect.disabled=true;
    $('aiProviderModel').parentElement.classList.add('hidden');
    $('aiProviderKey').classList.add('hidden');
    $('aiProviderEndpoint').classList.add('hidden');
    $('aiCustomModel').classList.add('hidden');
    $('aiFloxUseGemini').parentElement.classList.add('hidden');
    $('aiFloxGeminiModelLabel').classList.add('hidden');
    $('aiIncludeApprovedMemory').parentElement.classList.add('hidden');
    $('aiSendCanvas').parentElement.classList.add('hidden');
    $('aiSendCanvas').checked=true;
    [...$('aiMaxOutputTokens').options].forEach(option=>{if(Number(option.value)>2048)option.remove()});
    $('aiVisionNotice').textContent='Локальная vision-модель работает на этом компьютере. После загрузки модели интернет не нужен; холст и сообщения не отправляются в облако.';
    $('assistantModelLabel').textContent='Flox · локальная vision-модель';
    $('assistantMessages').firstElementChild.textContent='Привет! Я Flox. После загрузки локальной модели смогу анализировать текст и изображение текущего холста.';
    $('desktopAiInstallPanel').classList.remove('hidden');
    const install=$('installLocalAi');
    install.title='Загрузить локальную модель и проверенный runtime llama.cpp';
    install.onclick=async()=>{
      if(!requireAiAccess())return;
      install.disabled=true;
      try{
        const response=await fetch('/api/ai/local/install',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
        await refreshDesktopLocalAIStatus();
      }catch(error){
        install.disabled=false;
        setDesktopAIStatus(`Не удалось начать загрузку: ${error.message}`);
      }
    };
    setDesktopAIStatus('Проверяю состояние локальной модели…');
    void refreshDesktopLocalAIStatus();
  }
  async function refreshDesktopLocalAIStatus(){
    if(!desktopLocalAI)return;
    if(!apiReady){
      setDesktopAIStatus('Локальный сервер недоступен. Перезапустите desktop-приложение.');
      return;
    }
    try{
      const response=await fetch('/api/ai/local/status');
      const status=await response.json();
      if(!response.ok)throw new Error(status.error||`HTTP ${response.status}`);
      const install=$('installLocalAi');
      if(status.state==='downloading'){
        const percent=Math.min(100,Math.floor(status.downloaded_bytes*100/status.total_bytes));
        if(install){install.disabled=true;install.textContent=`Загрузка ИИ · ${percent}%`}
        setDesktopAIStatus(`Загрузка ${status.current_file||'локальной модели'} · ${percent}% · не закрывайте приложение`);
        if(!localAiStatusTimer)localAiStatusTimer=setTimeout(()=>{localAiStatusTimer=null;void refreshDesktopLocalAIStatus()},1000);
      }else if(status.installed){
        if(install){install.disabled=true;install.textContent='Локальная модель установлена'}
        setDesktopAIStatus(status.state==='running'
          ?`Локальная модель запущена (${status.execution_mode==='cpu'?'CPU':'GPU'}); можно работать без интернета.`
          :'Локальная модель готова к работе офлайн; загрузится в память при первом сообщении.');
      }else if(status.state==='failed'){
        if(install){install.disabled=false;install.textContent='Повторить загрузку ИИ'}
        setDesktopAIStatus(`Ошибка загрузки: ${status.error||'неизвестная ошибка'}`);
      }else{
        if(install){install.disabled=false;install.textContent='Загрузить ИИ (~2,3 ГБ)'}
        setDesktopAIStatus('Модель ещё не загружена. Первое скачивание (~2,3 ГБ) требует интернет; после загрузки Flox работает офлайн.');
      }
      if(status.memory){
        $('assistantLearningStatus').textContent=`Память: ${status.memory.used_tokens_estimate||0} / ${status.memory.limit_tokens||500000} примерно оценённых токенов · ${status.memory.examples||0} одобренных примеров · хранится локально`;
      }
    }catch(error){
      console.warn('Local AI status unavailable',error);
      setDesktopAIStatus(`Статус локальной модели недоступен: ${error.message}`);
    }
  }
  $('aiProviderMode').onchange=updateAiProviderFields;
  $('aiProviderModel').onchange=()=>{$('assistantModelLabel').textContent=`${AI_PROVIDER_NAMES[$('aiProviderMode').value]} · ${$('aiProviderModel').value}`};
  $('aiCustomModel').oninput=()=>{$('assistantModelLabel').textContent=`${AI_PROVIDER_NAMES.custom} · ${$('aiCustomModel').value||'model-id'}`};
  $('aiMaxOutputTokens').onchange=()=>{$('aiModelStatus').textContent=`Максимум ответа: ${Number($('aiMaxOutputTokens').value).toLocaleString('ru-RU')} токенов`};
  updateAiProviderFields();
  setupDesktopLocalAI();
  async function loadAiProvider(){
    if(!apiReady||!aiAccessAllowed())return;
    try{
      const response=await fetch('/api/ai/provider');
      const result=await response.json();
      if(!response.ok)return;
      const provider=result.provider;
      const mode=desktopLocalAI?'flox':['flox-mini','flox','gemini','openai','anthropic','deepseek','custom'].includes(provider.mode)?provider.mode:provider.mode==='internet'?'custom':'flox-mini';
      $('aiProviderMode').value=mode;updateAiProviderFields();
      if(desktopLocalAI){$('aiProviderMode').disabled=true;setupDesktopLocalAI()}
      if(mode==='custom'){$('aiCustomModel').value=provider.model||'';$('aiProviderEndpoint').value=provider.endpoint||''}
      else if(provider.model&&[...$('aiProviderModel').options].some(option=>option.value===provider.model))$('aiProviderModel').value=provider.model;
      const savedMaxTokens=Number(provider.max_output_tokens||1200);
      const maxTokensOption=[...$('aiMaxOutputTokens').options].find(option=>Number(option.value)===(desktopLocalAI?Math.min(2048,savedMaxTokens):savedMaxTokens));
      $('aiMaxOutputTokens').value=maxTokensOption?maxTokensOption.value:'1200';
      $('aiMemoryLimit').value=String(provider.memory_limit_tokens||(desktopLocalAI?500000:150000));
      $('aiIncludeApprovedMemory').checked=provider.include_approved_memory===true;
      $('aiFloxUseGemini').checked=provider.flox_use_gemini===true;
      $('aiFloxGeminiModel').value=provider.flox_gemini_model||'gemini-2.5-flash';
      $('aiSendCanvas').checked=desktopLocalAI||provider.send_canvas!==false;
      $('aiProviderKey').value='';
      $('assistantModelLabel').textContent=['flox-mini','flox'].includes(mode)?`${AI_PROVIDER_NAMES[mode]} · 0.1.0.1`:`${AI_PROVIDER_NAMES[mode]} · ${provider.model||$('aiProviderModel').value}`;
      $('aiModelStatus').textContent=desktopLocalAI?'Проверяю локальную vision-модель…':provider.configured?`Модель настроена.${provider.has_gemini_brain_key?' Gemini-движок сохранён.':''}`:'Локальный режим';
      await aiExampleCount();
      if(desktopLocalAI)await refreshDesktopLocalAIStatus();
    }catch(error){console.warn('Could not load AI provider',error)}
  }
  $('saveAiProvider').onclick=async()=>{
    if(!requireAiAccess())return;
    if(!apiReady){notify('Настройка чат-провайдера требует отдельно размещённого API; не публикуйте секретные ключи в статическом сайте');return}
    const mode=desktopLocalAI?'flox':$('aiProviderMode').value,enabled=!['flox-mini','flox','floxzert'].includes(mode);
    const payload={enabled,mode,endpoint:mode==='custom'?$('aiProviderEndpoint').value.trim():'',
      model:mode==='custom'?$('aiCustomModel').value.trim():$('aiProviderModel').value,api_key:$('aiProviderKey').value.trim(),
      max_output_tokens:Number($('aiMaxOutputTokens').value),memory_limit_tokens:Number($('aiMemoryLimit').value),
      include_approved_memory:$('aiIncludeApprovedMemory').checked,flox_use_gemini:$('aiFloxUseGemini').checked,
      flox_gemini_model:$('aiFloxGeminiModel').value,send_canvas:$('aiSendCanvas').checked};
    try{
      const response=await fetch('/api/ai/provider',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('aiProviderKey').value='';
      $('assistantModelLabel').textContent=enabled?`${AI_PROVIDER_NAMES[mode]} · ${payload.model}`:`${AI_PROVIDER_NAMES[mode]} · 0.1.0.1`;
      $('aiModelStatus').textContent=enabled?'Настройки модели сохранены.':`Настройки ${AI_PROVIDER_NAMES[mode]} сохранены.`;
      $('aiProviderFields').classList.add('hidden');$('aiSettingsToggle').setAttribute('aria-expanded','false');
      notify(enabled?`Провайдер ${AI_PROVIDER_NAMES[mode]} сохранён`:`Выбрана ${AI_PROVIDER_NAMES[mode]} 0.1.0.1`);
    }catch(error){notify(error.message)}
  };
  function renderSelectionChannels(){
    const select=$('selectionChannel');
    if(!select)return;
    const selected=select.value,channels=normalizeSelectionChannels(settings.selection_channels);
    settings.selection_channels=channels;
    select.replaceChildren();
    const placeholder=document.createElement('option');placeholder.value='';
    const names=Object.keys(channels).sort((a,b)=>a.localeCompare(b));
    placeholder.textContent=names.length?'Выберите сохранённое выделение':'Нет сохранённых выделений';
    select.appendChild(placeholder);
    names.forEach(name=>{const option=document.createElement('option');option.value=name;option.textContent=name;select.appendChild(option)});
    if(names.includes(selected))select.value=selected;
    $('deleteSelectionChannel').disabled=!names.length
  }
  function saveSelectionChannel(){
    const name=$('selectionChannelName').value.trim(),selectableIds=new Set(currentObjects().filter(isSelectableObject).map(object=>object.id));
    const selection=currentSelection().filter(object=>selectableIds.has(object.id));
    if(!name){notify('Введите имя для сохранённого выделения');$('selectionChannelName').focus();return}
    if(name.length>80){notify('Имя выделения не должно превышать 80 символов');return}
    if(!selection.length){notify('Сначала выделите доступные объекты на текущем кадре');return}
    const channels=normalizeSelectionChannels(settings.selection_channels),previous=channels[name]||[];
    if(Object.prototype.hasOwnProperty.call(channels,name)&&!window.confirm(`Заменить сохранённое выделение «${name}»?`))return;
    const total=Object.values(channels).reduce((sum,ids)=>sum+ids.length,0)-previous.length+selection.length;
    if(!Object.prototype.hasOwnProperty.call(channels,name)&&Object.keys(channels).length>=100){notify('Достигнут лимит в 100 сохранённых выделений');return}
    if(selection.length>10000||total>50000){notify('Выделение превышает лимит хранения каналов');return}
    channels[name]=[...new Set(selection.map(object=>object.id))];
    settings.selection_channels=channels;
    save();renderSelectionChannels();$('selectionChannel').value=name;
    notify(`Сохранено выделение «${name}»: ${selection.length} объект(а)`)
  }
  function loadSelectionChannel(){
    const name=$('selectionChannel').value,ids=settings.selection_channels?.[name];
    if(!name||!Array.isArray(ids)){notify('Выберите сохранённое выделение');return}
    const available=new Map(currentObjects().filter(isSelectableObject).map(object=>[object.id,object]));
    const matches=ids.filter(id=>available.has(id));
    if(!matches.length){notify('В сохранённом выделении нет доступных объектов на текущем кадре');return}
    setSelectionOperation(matches,'replace');
    materializeGeneratedSelection();render();
    if(matches.length<ids.length)notify(`Загружено ${matches.length} из ${ids.length}; остальные объекты находятся на другом кадре или заблокированы`)
  }
  function deleteSelectionChannel(){
    const name=$('selectionChannel').value;
    if(!name||!Object.prototype.hasOwnProperty.call(settings.selection_channels||{},name)){notify('Выберите сохранённое выделение');return}
    if(!window.confirm(`Удалить сохранённое выделение «${name}»?`))return;
    const channels={...settings.selection_channels};delete channels[name];settings.selection_channels=channels;
    save();renderSelectionChannels();notify(`Выделение «${name}» удалено`)
  }
  document.querySelectorAll('[data-selection-mode]').forEach(button=>button.onclick=()=>setSelectionMode(button.dataset.selectionMode));
  $('applyObjectName').onclick=()=>{
    const name=$('objectName').value.trim();
    if(!name){notify('Введите имя объекта');$('objectName').focus();return}
    const selection=editableSelection(selectionContents(currentSelection()));
    if(!selection.length){notify('Сначала выделите доступный объект');return}
    snapshot();selection.forEach(object=>object.name=name);finishChange();notify(`Имя применено к ${selection.length} объект(у)`)
  };
  $('applyObjectTags').onclick=()=>{
    const tags=[...new Set($('objectTags').value.split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,32);
    const selection=editableSelection(selectionContents(currentSelection()));
    if(!selection.length){notify('Сначала выделите доступный объект');return}
    snapshot();selection.forEach(object=>object.tags=[...tags]);finishChange();notify(`Теги применены к ${selection.length} объект(у)`)
  };
  $('selectBySearch').onclick=()=>{
    const query=$('selectionSearch').value.trim().toLowerCase();
    if(!query){notify('Введите имя или тег для поиска');$('selectionSearch').focus();return}
    const matches=currentObjects().filter(isSelectableObject).filter(object=>{
      const name=String(object.name||'').toLowerCase();
      const tags=(Array.isArray(object.tags)?object.tags:[]).join(' ').toLowerCase();
      return name.includes(query)||tags.includes(query)
    }).map(object=>object.id);
    setSelectionOperation(matches,'replace');materializeGeneratedSelection();render();
    notify(matches.length?`Выделено по поиску: ${matches.length}`:'Объекты по запросу не найдены')
  };
  $('saveSelection').onclick=saveSelectionChannel;
  $('loadSelection').onclick=loadSelectionChannel;
  $('deleteSelectionChannel').onclick=deleteSelectionChannel;
  $('invertSelection').onclick=invertSelection;
  $('newScene').onclick=()=>notify('Сцены и переходы между ними пока не реализованы');
  $('groupLayers').onclick=()=>notify('Группы слоёв пока не реализованы');$('addMask').onclick=()=>notify('Маски слоёв пока не реализованы');
  function libraryObjects(asset){
    if(Array.isArray(asset?.objects))return asset.objects.filter(object=>object&&typeof object==='object');
    return asset&&typeof asset.type==='string'?[asset]:[];
  }
  function renderAssetLibrary(){
    const list=$('assetList');
    if(!list)return;
    list.replaceChildren();
    if(!Array.isArray(assets)||!assets.length){
      const empty=document.createElement('div');empty.className='empty-assets';
      const icon=document.createElement('span');icon.textContent='✦';
      const title=document.createElement('strong');title.textContent='Пока пусто';
      const hint=document.createElement('small');hint.textContent='Выделите объекты и нажмите «Сохранить»';
      empty.append(icon,title,hint);list.append(empty);return;
    }
    assets.forEach((asset,index)=>{
      const objectsInAsset=libraryObjects(asset);
      const button=document.createElement('button');button.type='button';button.className='layer-item asset-library-item';
      button.disabled=!objectsInAsset.length;
      const icon=document.createElement('span');icon.className='layer-icon';icon.textContent='✦';
      const name=document.createElement('span');name.textContent=typeof asset.name==='string'&&asset.name.trim()?asset.name:`Элемент ${index+1}`;
      const count=document.createElement('span');count.className='layer-actions';count.textContent=String(objectsInAsset.length);
      button.title=objectsInAsset.length?`Добавить ${objectsInAsset.length} объект(а) на текущий кадр`:'В элементе нет объектов';
      button.setAttribute('aria-label',`${button.title}: ${name.textContent}`);
      button.append(icon,name,count);button.onclick=()=>loadLibraryAsset(asset);list.append(button);
    });
  }
  function saveSelectionToLibrary(){
    const selection=currentSelection();
    if(!selection.length){notify('Сначала выделите один или несколько объектов');return}
    const defaultName=selection.length===1
      ?selection[0].name||(selection[0].type==='text'?selection[0].text:selection[0].type)||'Элемент'
      :`Набор объектов ${assets.length+1}`;
    const name=$('assetNameInput').value.trim()||defaultName;
    assets.push({id:crypto.randomUUID(),name,objects:selection.map(object=>JSON.parse(JSON.stringify(object)))});
    $('assetNameInput').value='';
    renderAssetLibrary();save();
    notify(`В библиотеку сохранено объектов: ${selection.length}`);
  }
  function loadLibraryAsset(asset){
    const templates=libraryObjects(asset);
    if(!templates.length){notify('В выбранном элементе библиотеки нет объектов');return}
    const targetLayer=layers.find(layer=>layer.id===activeLayer&&!layer.locked)||layers.find(layer=>!layer.locked);
    if(!targetLayer){notify('Разблокируйте слой, чтобы добавить объекты');return}
    activeLayer=targetLayer.id;
    const offset=18;
    const copies=templates.map(template=>{
      const object=refreshObjectIds(JSON.parse(JSON.stringify(template)));
      setObjectLayerAndFrame(object,targetLayer.id,currentFrame);
      delete object.generatedTween;
      translateObjectGeometry(object,offset,offset);
      return object;
    });
    snapshot();objects.push(...copies);selectedIds=new Set(copies.map(object=>object.id));selectedId=copies[0].id;
    finishChange();notify(`На холст добавлено объектов: ${copies.length}`);
  }
  $('saveAsset').onclick=$('saveCurrentAsset').onclick=saveSelectionToLibrary;
  function setCurveSmoothingEnabled(enabled,announce=true){
    settings.curve_smoothing_enabled=Boolean(enabled);
    if(settings.curve_smoothing_enabled&&settings.curve_smoothing==='off')settings.curve_smoothing='light';
    $('smoothingMode').value=settings.curve_smoothing;
    $('smoothingEnabled').checked=settings.curve_smoothing_enabled;
    save();
    if(announce)notify(settings.curve_smoothing_enabled?'Пассивное сглаживание включено':'Пассивное сглаживание выключено')
  }
  $('smoothingMode').onchange=e=>{settings.curve_smoothing=e.target.value;setCurveSmoothingEnabled(e.target.value!=='off',false)};
  $('smoothingEnabled').onchange=e=>setCurveSmoothingEnabled(e.target.checked);
  $('smoothingSensitivity').oninput=e=>{settings.smoothing_sensitivity=Number(e.target.value);$('smoothingSensitivityValue').textContent=`${e.target.value}%`;save()};
  $('smoothingJitter').oninput=e=>{settings.smoothing_jitter_threshold=Number(e.target.value);$('smoothingJitterValue').textContent=`${e.target.value} px`;save()};
  document.querySelectorAll('[data-feature]').forEach(input=>input.onchange=()=>{settings.features[input.dataset.feature]=input.checked;save()});
  $('straightenButton').onclick=()=>{
    const strokes=currentSelection().filter(object=>object.type==='stroke'),editable=editableSelection(strokes);
    if(!strokes.length){notify('Выберите один или несколько свободных штрихов');return}
    if(!editable.length){notify('Выпрямление недоступно: выбранные штрихи заблокированы');return}
    const replacements=editable.map(object=>({object,corrected:smoothStroke(object,true)})).filter(item=>item.corrected!==item.object);
    if(!replacements.length){notify('Выбранные штрихи слишком короткие для коррекции');return}
    snapshot();
    replacements.forEach(({object,corrected})=>{objects[objects.indexOf(object)]=corrected});
    finishChange();
    notify(`Исправлено штрихов: ${replacements.length}${editable.length<strokes.length?`; пропущено заблокированных: ${strokes.length-editable.length}`:''}`)
  };
  function showManager(title){$('managerTitle').textContent=title;$('managerBody').replaceChildren();$('managerModal').classList.remove('hidden')}
  function createManagerItem(title,detail,action,current=false){const button=document.createElement('button');button.type='button';button.className='manager-item'+(current?' current':'');const copy=document.createElement('span');copy.className='manager-item-copy';const name=document.createElement('b');name.textContent=title;const sub=document.createElement('small');sub.textContent=detail;copy.append(name,sub);const label=document.createElement('span');label.className='manager-item-action';label.textContent=current?'ОТКРЫТ':'ОТКРЫТЬ';button.append(copy,label);button.onclick=action;return button}
  async function loadProject(projectId){if(currentProjectRole!=='viewer')await flushSave();const response=await fetch(`/api/projects/${encodeURIComponent(projectId)}`);const project=await response.json();if(!response.ok)throw new Error(project.error||`HTTP ${response.status}`);currentProjectId=project.id;currentProjectRole=project.role||'owner';projectRevision=project.revision;projectDirty=false;saveBlocked=false;applyProjectData(project.data);localStorage.setItem('floxzert-project-id',currentProjectId);localStorage.setItem('floxzert-project',JSON.stringify(projectData()));history=[];redoStack=[];updateSaveStatus(currentProjectRole==='viewer'?'Проект открыт только для просмотра':'Все изменения сохранены');renderLayers();renderTimeline();render()}
  $('projectSwitcher').onclick=async()=>{if(!apiReady){notify('Список облачных проектов требует подключённого API; текущий проект хранится в браузере');return}try{const response=await fetch('/api/projects');const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);showManager('Открыть проект');const body=$('managerBody'),list=document.createElement('div');list.className='manager-list';result.projects.forEach(project=>list.appendChild(createManagerItem(project.name,`Изменён ${project.updated_at} · версия ${project.revision}`,async()=>{try{await loadProject(project.id);$('managerModal').classList.add('hidden')}catch(error){showManagerError(error.message)}} ,project.id===currentProjectId)));body.appendChild(list);const form=document.createElement('form');form.className='manager-form';const input=document.createElement('input');input.name='name';input.maxLength=160;input.required=true;input.placeholder='Название нового проекта';const create=document.createElement('button');create.type='submit';create.textContent='Создать проект';form.append(input,create);form.onsubmit=async event=>{event.preventDefault();try{await flushSave();const createdResponse=await fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:input.value.trim()})});const created=await createdResponse.json();if(!createdResponse.ok)throw new Error(created.error||`HTTP ${createdResponse.status}`);currentProjectId=created.id;currentProjectRole='owner';projectRevision=created.revision;projectDirty=false;saveBlocked=false;applyProjectData(created.data);localStorage.setItem('floxzert-project-id',currentProjectId);localStorage.setItem('floxzert-project',JSON.stringify(projectData()));history=[];redoStack=[];renderLayers();renderTimeline();render();$('managerModal').classList.add('hidden')}catch(error){showManagerError(error.message)}};body.appendChild(form)}catch(error){updateSaveStatus('Не удалось загрузить проекты','error');console.error('Project list failed',error)}};
  function showManagerError(message){const error=document.createElement('div');error.className='manager-error';error.textContent=message;$('managerBody').appendChild(error)}
  $('historyButton').onclick=async()=>{if(!apiReady||!currentProjectId){notify('История версий доступна при подключённом backend API; текущая копия сохраняется в браузере');return}try{const response=await fetch(`/api/projects/${encodeURIComponent(currentProjectId)}/revisions`);const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);const projectId=currentProjectId;showManager('История версий');const list=document.createElement('div');list.className='manager-list';result.revisions.forEach(revision=>list.appendChild(createManagerItem(`Версия ${revision.revision}`,revision.created_at,()=>{showManager('Восстановление версии');const message=document.createElement('p');message.className='manager-confirm';message.textContent=`Восстановить версию ${revision.revision}? Текущая версия останется в истории.`;const actions=document.createElement('div');actions.className='manager-confirm-actions';const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent='Отмена';cancel.onclick=()=>$('historyButton').click();const confirmRestore=document.createElement('button');confirmRestore.type='button';confirmRestore.textContent='Восстановить';confirmRestore.onclick=async()=>{confirmRestore.disabled=true;try{await flushSave();const restoreResponse=await fetch(`/api/projects/${encodeURIComponent(projectId)}/restore`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:revision.revision,expected_revision:projectRevision})});const restored=await restoreResponse.json();if(!restoreResponse.ok)throw new Error(restored.error||`HTTP ${restoreResponse.status}`);projectRevision=restored.revision;projectDirty=false;saveBlocked=false;applyProjectData(restored.data);localStorage.setItem('floxzert-project',JSON.stringify(projectData()));history=[];redoStack=[];updateSaveStatus(`Восстановлена версия ${revision.revision}`);renderLayers();renderTimeline();render();$('managerModal').classList.add('hidden')}catch(error){showManagerError(error.message);confirmRestore.disabled=false}};actions.append(cancel,confirmRestore);$('managerBody').append(message,actions)} ,revision.revision===projectRevision)));$('managerBody').appendChild(list)}catch(error){updateSaveStatus('Не удалось загрузить историю','error');console.error('Version history failed',error)}};
  $('closeManager').onclick=()=>$('managerModal').classList.add('hidden');
  function featureFlagStatus(id,enabled){
    if(id===TEAM_SSO_FEATURE_ID)return enabled?'Флаг включён · доступен после настройки OIDC':'Флаг выключен';
    if(id===COMMUNITY_FORUM_FEATURE_ID)return enabled?'Включено · доступно в Сообществе':'Выключено';
    return enabled?'Флаг включён · модуль может быть недоступен':'Флаг выключен';
  }
  function renderFeatureCatalog(){
    const catalog=$('featureCatalog');
    if(!catalog||!window.FloxFeatureCatalog)return;
    const query=($('featureSearch')?.value||'').trim().toLowerCase();
    catalog.replaceChildren();
    let count=0;
    for(const [category,items] of window.FloxFeatureCatalog){
      const matches=items.filter(name=>!query||name.toLowerCase().includes(query)||category.toLowerCase().includes(query));
      if(!matches.length)continue;
      count+=matches.length;
      const section=document.createElement('section');
      section.className='feature-category';
      const title=document.createElement('h3');
      title.textContent=`${category} · ${matches.length}`;
      section.appendChild(title);
      const grid=document.createElement('div');
      grid.className='feature-grid';
      for(const name of matches){
        const id=`catalog:${category}:${name}`;
        const card=document.createElement('label');
        card.className='feature-card';
        const icon=document.createElement('span');
        icon.className='feature-icon';
        icon.textContent='◈';
        const copy=document.createElement('span');
        const b=document.createElement('b');
        b.textContent=name;
        const small=document.createElement('small');
        small.textContent=featureFlagStatus(id,Boolean(settings.features[id]));
        copy.append(b,small);
        const input=document.createElement('input');
        input.type='checkbox';
        input.dataset.featureId=id;
        input.checked=Boolean(settings.features[id]);
        input.onchange=()=>{
          settings.features[id]=input.checked;
          small.textContent=featureFlagStatus(id,input.checked);
          if(id===TEAM_SSO_FEATURE_ID)setAccountMode(accountMode);
          save();
        };
        card.append(icon,copy,input);
        grid.appendChild(card);
      }
      section.appendChild(grid);
      catalog.appendChild(section);
    }
    if($('featureCount'))$('featureCount').textContent=`${count} функций`;
  }
  function applyTheme(name){
    const root=document.documentElement;
    if(name==='light'){root.style.colorScheme='light';root.style.setProperty('--bg','#edf2fa');root.style.setProperty('--panel','#f7f9fd');root.style.setProperty('--panel2','#e8eef8');root.style.setProperty('--line','#d3deeb');root.style.setProperty('--text','#172033');root.style.setProperty('--accent','#1677d2')}
    else if(name==='dark'){root.style.colorScheme='dark';root.style.setProperty('--bg','#0d1118');root.style.setProperty('--panel','#151b26');root.style.setProperty('--panel2','#202938');root.style.setProperty('--line','#293649');root.style.setProperty('--text','#edf4ff');root.style.setProperty('--accent','#60a5fa')}
    else {root.style.colorScheme='dark';root.style.setProperty('--bg',name==='custom'?settings.customTheme?.background||'#111722':'#111722');root.style.setProperty('--panel',name==='custom'?settings.customTheme?.panel||'#1a2230':'#1a2230');root.style.setProperty('--panel2','#202938');root.style.setProperty('--line','#2d3a4d');root.style.setProperty('--text','#edf4ff');root.style.setProperty('--accent',name==='custom'?settings.customTheme?.accent||'#3897f0':'#3897f0')}
    settings.theme=name;
    save();
  }
  function renderLearning(){
    const list=$('learningChecklist');
    if(!list)return;
    const steps=[
      'Выбрать инструмент','Нарисовать фигуру','Скопировать кадр','Изменить заливку','Изменить прозрачность','Размыть объект','Попробовать Ctrl+ЛКМ',
      'Стереть ластиком','Залить фигуру','Провести линию','Создать эллипс','Создать многоугольник или звезду','Добавить текст','Выделить лассо','Взять цвет пипеткой','Настроить градиент','Добавить тень','Скруглить углы','Создать слой','Сгруппировать объекты','Сохранить деталь в библиотеку','Отменить действие','Включить сетку','Изменить масштаб','Добавить кадр','Создать ключевой кадр','Запустить motion tween','Включить onion skin','Запустить предпросмотр','Экспортировать PNG','Открыть настройки','Открыть ИИ-ассистента','Открыть сообщество','Создать аккаунт или войти','Пройти приветственный гайд'
    ];
    list.replaceChildren();
    const progress=JSON.parse(localStorage.getItem('floxzert-learning')||'{}');
    const completed=steps.filter(step=>progress[step]).length;
    const progressRow=document.createElement('div');progressRow.className='learning-progress-row';
    progressRow.innerHTML=`<span>${completed} из ${steps.length} выполнено</span><div class="learning-progress-bar"><i style="width:${completed/steps.length*100}%"></i></div>`;
    list.appendChild(progressRow);
    for(const step of steps){
      const row=document.createElement('label');
      row.className='learning-item';
      const input=document.createElement('input');
      input.type='checkbox';
      input.checked=Boolean(progress[step]);
      input.onchange=()=>{progress[step]=input.checked;localStorage.setItem('floxzert-learning',JSON.stringify(progress));renderLearning();queueCloudSyncState()};
      const text=document.createElement('span');
      text.textContent=step;
      row.append(input,text);
      list.appendChild(row);
    }
  }
  let cloudSyncTimer=null,cloudSyncLoaded=false;
  function cloudSyncStatePayload(){
    const learning=JSON.parse(localStorage.getItem('floxzert-learning')||'{}');
    const challenges=JSON.parse(localStorage.getItem('floxzert-learning-challenges')||'{}');
    const tutorials=JSON.parse(localStorage.getItem('floxzert-tutorial-progress')||'{}');
    const onboarding=JSON.parse(localStorage.getItem('floxzert-onboarding-progress')||'{}');
    const profile=JSON.parse(localStorage.getItem('floxzert-account')||'null')||{};
    const settingsState={
      theme:settings.theme,
      custom_theme:settings.customTheme||{},
      language:profile.language||'ru',
      timezone:profile.timezone||''
    };
    return {learning,challenges,tutorials,onboarding,profile,settings:settingsState};
  }
  async function loadCloudSyncState(){
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token'))return;
    try{
      const response=await fetch('/api/sync-state');
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      const state=result.state||{};
      if(state.learning&&typeof state.learning==='object'){
        const local=JSON.parse(localStorage.getItem('floxzert-learning')||'{}');
        const merged={...state.learning,...local};
        localStorage.setItem('floxzert-learning',JSON.stringify(merged));
      }
      if(state.challenges&&typeof state.challenges==='object'){
        const local=JSON.parse(localStorage.getItem('floxzert-learning-challenges')||'{}');
        const merged={...state.challenges,...local};
        localStorage.setItem('floxzert-learning-challenges',JSON.stringify(merged));
      }
      if(state.tutorials&&typeof state.tutorials==='object'){
        const local=JSON.parse(localStorage.getItem('floxzert-tutorial-progress')||'{}');
        const merged={...state.tutorials,...local};
        localStorage.setItem('floxzert-tutorial-progress',JSON.stringify(merged));
      }
      if(state.onboarding&&typeof state.onboarding==='object'){
        const local=JSON.parse(localStorage.getItem('floxzert-onboarding-progress')||'{}');
        if(!local.completed)localStorage.setItem('floxzert-onboarding-progress',JSON.stringify(state.onboarding));
      }
      if(state.profile&&typeof state.profile==='object'){
        const local=JSON.parse(localStorage.getItem('floxzert-account')||'null')||{};
        const merged={...state.profile,...local};
        localStorage.setItem('floxzert-account',JSON.stringify(merged));
        if($('accountLanguage'))$('accountLanguage').value=merged.language||'ru';
        if($('accountTimezone'))$('accountTimezone').value=merged.timezone||$('accountTimezone').value;
      }
      cloudSyncLoaded=true;
      syncAccountOverview();
      renderLearning();
      renderLearningResources();
    }catch(error){console.warn('Could not load cloud sync state',error)}
  }
  function queueCloudSyncState(){
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token'))return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer=setTimeout(async()=>{
      try{
        await fetch('/api/sync-state',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({state:cloudSyncStatePayload()})
        });
      }catch(error){console.warn('Could not save cloud sync state',error)}
    },400);
  }
  const LEARNING_TEMPLATES=[
    {id:'blank',name:'Пустой проект',description:'Чистый холст для свободного рисования.',kind:'blank'},
    {id:'character',name:'Карточка персонажа',description:'Простая заготовка с фоном, силуэтом и двумя акцентными фигурами.',kind:'character'},
    {id:'poster',name:'Мини-постер',description:'Фон, рамка, заголовок и декоративные элементы.',kind:'poster'},
    {id:'icon',name:'Набор иконок',description:'Квадратная сетка для тренировки повторяющихся геометрических фигур.',kind:'icon'}
  ];
  const LEARNING_CHALLENGES=[
    {id:'shape-triangle',name:'Три геометрии',description:'Нарисуйте треугольник, эллипс и прямоугольник.'},
    {id:'copy-frame',name:'Два кадра движения',description:'Скопируйте кадр и сдвиньте фигуру на следующий кадр.'},
    {id:'fill-opacity',name:'Цвет и прозрачность',description:'Выберите фигуру, измените заливку и установите прозрачность.'}
  ];
  const OFFICIAL_TUTORIALS=[
    {id:'drawing-basics',title:'Базовое рисование',text:'Выберите кисть и проведите штрих. Затем выберите ластик и удалите лишнее.'},
    {id:'copy-frame',title:'Копирование кадра',text:'Нарисуйте форму в первом кадре, нажмите копирование кадра и сдвиньте объект во втором.'},
    {id:'fill-opacity',title:'Заливка и прозрачность',text:'Выберите фигуру, включите заливку, задайте цвет и настройте непрозрачность.'},
    {id:'blur-multiselect',title:'Размытие и Ctrl+ЛКМ',text:'Выберите несколько объектов Ctrl+ЛКМ и примените размытие к выделению.'}
  ];
  let learningReviewState={assessments:{},certificate:null},learningReviewLoading=false,learningReviewLoaded=false,learningReviewUser='',learningReviewError='';
  function learningAccountKey(){
    const account=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    return account?.id||account?.email||''
  }
  async function loadLearningReview(force=false){
    const user=learningAccountKey(),hasCloudAccount=Boolean(cloudApiBase&&localStorage.getItem('floxzert-cloud-token'));
    if(user!==learningReviewUser){
      learningReviewUser=user;learningReviewState={assessments:{},certificate:null};
      learningReviewLoaded=false;learningReviewLoading=false;learningReviewError=''
    }
    if(!hasCloudAccount){learningReviewLoaded=true;return}
    if(learningReviewLoading||learningReviewLoaded&&!force)return;
    learningReviewLoading=true;
    try{
      const response=await fetch('/api/learning'),result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      learningReviewState={assessments:result.assessments||{},certificate:result.certificate||null};
      learningReviewLoaded=true;learningReviewError=''
    }catch(error){
      console.error('Learning review status failed',error);
      learningReviewLoaded=true;learningReviewError=error.message||'ошибка сервера'
    }finally{
      learningReviewLoading=false;
      renderLearningResources()
    }
  }
  async function submitLearningAssessment(assessmentId,progressKey,progressId){
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')){
      notify('Проверка работы и сертификат доступны после входа в облачный аккаунт');return
    }
    if(!apiReady||!currentProjectId){
      notify('Сначала откройте или сохраните проект в облако');return
    }
    try{
      await flushSave();
      const response=await fetch('/api/learning/submit',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({project_id:currentProjectId,assessment_id:assessmentId})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      learningReviewState={assessments:result.assessments||{},certificate:result.certificate||null};
      learningReviewLoaded=true;
      if(result.passed){
        if(progressKey){
          const progress=JSON.parse(localStorage.getItem(progressKey)||'{}');
          progress[progressId]=true;localStorage.setItem(progressKey,JSON.stringify(progress))
        }
        notify(result.certificate?'Работа проверена. Сертификат курса выдан.':'Работа проверена и зачтена')
      }else notify(`Работа пока не зачтена: ${(result.missing||[]).join('; ')}`);
      queueCloudSyncState();renderLearningResources()
    }catch(error){
      console.error('Learning assessment submission failed',error);
      notify(`Не удалось проверить работу: ${error.message}`)
    }
  }
  function createLearningTemplate(kind){
    const base={
      schema_version:1,format:'FLOSK',format_version:1,name:'Новый проект',
      width:1920,height:1200,fps:12,background:'#fbfaf7',
      objects:[],layers:[
        {id:'layer-1',name:'Эскиз',visible:true,locked:false,opacity:100},
        {id:'layer-2',name:'Персонаж',visible:true,locked:false,opacity:100},
        {id:'layer-3',name:'Фон',visible:true,locked:false,opacity:100}
      ],assets:[],frame_count:12,frame_states:{},settings:{...settings,features:{}}
    };
    const rect=(id,x,y,x2,y2,fill,stroke='#20202a',layer='layer-3')=>({
      id,type:'rect',x,y,x2,y2,frame:1,layer,fill,stroke,stroke_width:3,opacity:100,rotation:0,locked:false
    });
    const ellipse=(id,x,y,x2,y2,fill,stroke='#20202a',layer='layer-2')=>({
      id,type:'ellipse',x,y,x2,y2,frame:1,layer,fill,stroke,stroke_width:3,opacity:100,rotation:0,locked:false
    });
    const text=(id,x,y,value,color='#20202a')=>({
      id,type:'text',x,y,x2:x+680,y2:y+120,frame:1,layer:'layer-1',text:value,
      font:'Manrope',font_size:72,color,fill:'',stroke:'',stroke_width:0,opacity:100,rotation:0,locked:false
    });
    if(kind==='character'){
      base.name='Карточка персонажа';
      base.objects=[rect('character-bg',130,90,1790,1110,'#e8f1fa'),ellipse('character-head',680,220,1240,780,'#f0a36b'),rect('character-body',760,760,1160,1040,'#3897f0'),text('character-label',590,980,'Персонаж','#20202a')];
    }else if(kind==='poster'){
      base.name='Мини-постер';
      base.objects=[rect('poster-bg',90,70,1830,1130,'#172033'),rect('poster-frame',180,160,1740,1040,'#172033','#f0a36b','layer-1'),text('poster-title',320,330,'МОЯ ИСТОРИЯ','#f7f3ea'),rect('poster-accent',330,520,920,760,'#e05d8a','#e05d8a','layer-2')];
      base.background='#172033';
    }else if(kind==='icon'){
      base.name='Набор иконок';
      base.objects=[];
      for(let row=0;row<3;row++){
        for(let col=0;col<4;col++){
          const x=220+col*390,y=170+row*300;
          base.objects.push(rect(`icon-${row}-${col}`,x,y,x+260,y+220,(col+row)%2?'#3897f0':'#f0a36b','#20202a','layer-2'));
          base.objects.push(ellipse(`icon-dot-${row}-${col}`,x+80,y+55,x+180,y+155,(col+row)%2?'#f0a36b':'#3897f0','#20202a','layer-1'));
        }
      }
    }else base.name='Пустой проект';
    return base;
  }
  function loadLearningTemplate(templateId){
    const template=LEARNING_TEMPLATES.find(item=>item.id===templateId);
    if(!template)return;
    snapshot();
    applyProjectData(createLearningTemplate(template.kind));
    projectDirty=true;
    save();
    renderLayers();renderTimeline();render();
    markLearningComplete(`Шаблон «${template.name}»`);
    $('settingsModal').classList.add('hidden');
    notify(`Шаблон «${template.name}» открыт`);
  }
  function renderLearningResources(){
    const templates=$('learningTemplates'),challenges=$('learningChallenges');
    const tutorials=$('learningTutorials'),community=$('learningCommunity');
    void loadLearningReview();
    if(templates){
      templates.replaceChildren();
      for(const template of LEARNING_TEMPLATES){
        const card=document.createElement('div');card.className='learning-template-card';
        const title=document.createElement('b');title.textContent=template.name;
        const description=document.createElement('small');description.textContent=template.description;
        const button=document.createElement('button');button.type='button';button.textContent='Открыть шаблон';
        button.onclick=()=>loadLearningTemplate(template.id);
        card.append(title,description,button);templates.appendChild(card);
      }
    }
    if(challenges){
      challenges.replaceChildren();
      for(const challenge of LEARNING_CHALLENGES){
        const assessmentId=`challenge:${challenge.id}`,passed=Boolean(learningReviewState.assessments[assessmentId]);
        const card=document.createElement('div');card.className='learning-template-card'+(passed?' completed':'');
        const title=document.createElement('b');title.textContent=challenge.name;
        const description=document.createElement('small');description.textContent=challenge.description;
        const status=document.createElement('small');status.textContent=passed?'Проверено сервером':learningReviewLoading?'Загружаем статус проверки…':learningReviewError?`Не удалось загрузить статус: ${learningReviewError}`:!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')?'Войдите в облачный аккаунт для проверки':!currentProjectId?'Откройте или сохраните проект в облако':'Выполните задание в текущем проекте для проверки';
        const button=document.createElement('button');button.type='button';button.textContent=passed?'Отправить повторно':'Отправить работу на проверку';
        button.disabled=learningReviewLoading;
        button.onclick=()=>submitLearningAssessment(assessmentId,'floxzert-learning-challenges',challenge.id);
        card.append(title,description,status,button);challenges.appendChild(card);
      }
    }
    if(tutorials){
      tutorials.replaceChildren();
      for(const tutorial of OFFICIAL_TUTORIALS){
        const assessmentId=`tutorial:${tutorial.id}`,passed=Boolean(learningReviewState.assessments[assessmentId]);
        const card=document.createElement('div');card.className='learning-template-card'+(passed?' completed':'');
        const title=document.createElement('b');title.textContent=tutorial.title;
        const text=document.createElement('small');text.textContent=tutorial.text;
        const status=document.createElement('small');status.textContent=passed?'Практическое задание проверено сервером':learningReviewLoading?'Загружаем статус проверки…':learningReviewError?`Не удалось загрузить статус: ${learningReviewError}`:!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')?'Войдите в облачный аккаунт для проверки':!currentProjectId?'Откройте или сохраните проект в облако':'Выполните задание в текущем проекте для проверки';
        const button=document.createElement('button');button.type='button';button.textContent=passed?'Отправить повторно':'Отправить работу на проверку';
        button.disabled=learningReviewLoading;
        button.onclick=()=>submitLearningAssessment(assessmentId,'floxzert-tutorial-progress',tutorial.id);
        card.append(title,text,status,button);tutorials.appendChild(card);
      }
    }
    if(community){
      community.replaceChildren();
      const forumCard=document.createElement('div');forumCard.className='learning-template-card';
      const forumTitle=document.createElement('b');forumTitle.textContent='Форум сообщества';
      const forumText=document.createElement('small');forumText.textContent='Друзья, проекты и тулбокс доступны в разделе совместной работы.';
      const forumButton=document.createElement('button');forumButton.type='button';forumButton.textContent='Открыть сообщество';
      forumButton.onclick=()=>openSocial('forum');
      forumCard.append(forumTitle,forumText,forumButton);
      const certificateCard=document.createElement('div');certificateCard.className='learning-template-card';
      const certificateTitle=document.createElement('b');certificateTitle.textContent='Сертификация';
      const passedCount=Object.keys(learningReviewState.assessments).length;
      const certificateText=document.createElement('small');
      certificateText.textContent=learningReviewState.certificate
        ?`Курс пройден. Сертификат ${learningReviewState.certificate.id} выдан ${learningReviewState.certificate.issued_at}.`
        :!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')
          ?'Войдите в облачный аккаунт, чтобы отправлять работы на проверку и получить сертификат.'
          :learningReviewError
            ?`Не удалось загрузить статус проверки: ${learningReviewError}`
            :`Проверено сервером: ${passedCount}/7 заданий. Сертификат выдаётся после успешной проверки всех работ.`;
      const certificateButton=document.createElement('button');certificateButton.type='button';certificateButton.textContent='Обновить статус сертификата';
      certificateButton.disabled=!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')||learningReviewLoading;
      certificateButton.onclick=async()=>{
        await loadLearningReview(true);
        if(learningReviewState.certificate)notify(`Сертификат курса: ${learningReviewState.certificate.id}`);
        else notify(`Проверено ${Object.keys(learningReviewState.assessments).length} из 7 работ`)
      };
      certificateCard.append(certificateTitle,certificateText,certificateButton);
      community.append(forumCard,certificateCard);
    }
  }
  function markLearningComplete(step){
    try{
      const progress=JSON.parse(localStorage.getItem('floxzert-learning')||'{}');
      progress[step]=true;
      localStorage.setItem('floxzert-learning',JSON.stringify(progress));
      renderLearning();
      queueCloudSyncState();
    }catch(error){console.warn('Could not update learning progress',error)}
  }
  if($('featureSearch'))$('featureSearch').oninput=renderFeatureCatalog;
  document.querySelectorAll('[data-theme]').forEach(button=>button.onclick=()=>applyTheme(button.dataset.theme));
  for(const id of ['themeAccent','themeBackground','themePanel']){
    if($(id))$(id).oninput=()=>{
      const property=id==='themeAccent'?'accent':id==='themeBackground'?'background':'panel';
      document.documentElement.style.setProperty(property==='accent'?'--accent':property==='background'?'--bg':'--panel',$(id).value);
      settings.theme='custom';
      settings.customTheme={accent:$('themeAccent').value,background:$('themeBackground').value,panel:$('themePanel').value};
      save();
    };
  }
  async function createLocalCredential(password){
    const salt=crypto.getRandomValues(new Uint8Array(16));
    const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:120000,hash:'SHA-256'},base,256);
    const bytes=new Uint8Array(bits);
    return {algorithm:'PBKDF2-SHA256',iterations:120000,salt:Array.from(salt),hash:Array.from(bytes)};
  }
  let accountMode='register',captchaToken='',captchaWidgetId=null,activePasswordResetToken='',activeTotpChallenge='';
  function syncTotpButtons(enabled=false){
    const loggedIn=Boolean(localStorage.getItem('floxzert-cloud-token'));
    $('enableTotp').classList.toggle('hidden',!loggedIn||enabled);
    $('disableTotp').classList.toggle('hidden',!loggedIn||!enabled);
  }
  function setAccountMode(mode){
    accountMode=mode;
    const cloudEnabled=Boolean(cloudApiBase),registering=mode==='register';
    $('accountEmail').required=cloudEnabled;
    $('accountNameField').classList.toggle('hidden',cloudEnabled&&!registering);
    $('accountName').required=cloudEnabled&&registering;
    $('accountPasswordConfirmField').classList.toggle('hidden',cloudEnabled&&!registering);
    $('accountPasswordConfirm').required=cloudEnabled&&registering;
    $('accountConsentField').classList.toggle('hidden',cloudEnabled&&!registering);
    $('accountConsent').required=cloudEnabled&&registering;
    $('accountAvatarField').classList.toggle('hidden',cloudEnabled);
    $('accountPlanField').classList.toggle('hidden',cloudEnabled);
    $('accountCaptcha').classList.toggle('hidden',!cloudEnabled||desktopLocalAI||!turnstileSiteKey||!registering);
    $('accountModeToggle').classList.toggle('hidden',!cloudEnabled);
    $('accountMagicLinkRequest').classList.toggle('hidden',!cloudEnabled||registering);
    $('accountEmailVerificationResend').classList.toggle('hidden',!cloudEnabled||registering);
    $('accountPasswordResetRequest').classList.toggle('hidden',!cloudEnabled||registering);
    $('accountSsoContinue').classList.toggle(
      'hidden',!cloudEnabled||registering||!settings.features[TEAM_SSO_FEATURE_ID]
    );
    $('accountLogout').classList.toggle('hidden',!cloudEnabled||!localStorage.getItem('floxzert-cloud-token'));
    $('saveCloudProfile').classList.toggle('hidden',!cloudEnabled||registering||!localStorage.getItem('floxzert-cloud-token'));
    $('accountSubmit').textContent=cloudEnabled?(registering?'Создать аккаунт':'Войти'):'Сохранить локальный профиль';
    $('accountModeToggle').textContent=registering?'Уже есть аккаунт? Войти':'Нет аккаунта? Зарегистрироваться';
    $('accountPassword').autocomplete=cloudEnabled&&!registering?'current-password':'new-password';
    if(cloudEnabled&&registering&&captchaWidgetId!==null&&window.turnstile){
      captchaToken='';
      window.turnstile.reset(captchaWidgetId);
    }
    if(cloudEnabled&&registering&&!desktopLocalAI)initializeAccountCaptcha();
    if(cloudEnabled)syncTotpButtons(Boolean(JSON.parse(localStorage.getItem('floxzert-account')||'null')?.totp_enabled));
  }
  function initializeAccountCaptcha(){
    if(!cloudApiBase||desktopLocalAI||!turnstileSiteKey||accountMode!=='register')return;
    const mountCaptcha=()=>{
      if(!window.turnstile||captchaWidgetId!==null)return;
      captchaWidgetId=window.turnstile.render($('accountCaptcha'),{
        sitekey:turnstileSiteKey,
        callback:token=>{captchaToken=token},
        'expired-callback':()=>{captchaToken=''},
        'error-callback':()=>{captchaToken=''}
      });
    };
    if(window.turnstile){mountCaptcha();return}
    if(document.getElementById('cloudflare-turnstile-script'))return;
    const script=document.createElement('script');
    script.id='cloudflare-turnstile-script';
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async=true;script.defer=true;
    script.onload=mountCaptcha;
    script.onerror=()=>{$('accountStatus').textContent='Не удалось загрузить проверку Cloudflare Turnstile.'};
    document.head.appendChild(script);
  }
  async function submitCloudAccount(){
    const registering=accountMode==='register',email=$('accountEmail').value.trim(),password=$('accountPassword').value;
    if(password.length<10||password.length>128)throw new Error('Пароль должен содержать от 10 до 128 символов');
    if(registering){
      if($('accountName').value.trim().length<1)throw new Error('Укажите имя профиля');
      if(password!==$('accountPasswordConfirm').value)throw new Error('Пароли не совпадают');
      if(!$('accountConsent').checked)throw new Error('Нужно принять условия и политику конфиденциальности');
      if(!desktopLocalAI&&!turnstileSiteKey)throw new Error('Веб-проверка CAPTCHA ещё не настроена владельцем сервиса');
      if(!desktopLocalAI&&!captchaToken)throw new Error('Пройдите проверку человека перед регистрацией');
    }
    const response=await fetch(registering?'/api/auth/register':'/api/auth/login',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        email,password,
        ...(registering?{name:$('accountName').value.trim(),consent:$('accountConsent').checked,captcha_token:desktopLocalAI?'':captchaToken}:{})
      })
    });
    const result=await response.json();
    if(!response.ok){
      if(result.code==='email_verification_not_configured'){
        throw new Error('Регистрация временно недоступна: на сервере не настроена отправка письма подтверждения. Администратору нужно задать SMTP-переменные FLOXZERT_SMTP_HOST, FLOXZERT_SMTP_USER, FLOXZERT_SMTP_PASSWORD и FLOXZERT_SMTP_FROM в Railway.');
      }
      if(result.code==='email_not_verified'||result.code==='verification_email_failed'){
        $('accountEmail').value=email;
        $('accountPassword').value='';$('accountPasswordConfirm').value='';
        setAccountMode('login');
        $('accountStatus').textContent=result.error||'Подтвердите адрес электронной почты, прежде чем войти.';
        return;
      }
      throw new Error(result.error||`HTTP ${response.status}`);
    }
    if(response.status===202&&result.totp_required){
      activeTotpChallenge=result.challenge||'';
      $('accountForm').classList.add('hidden');
      $('accountProviderGrid').classList.add('hidden');
      $('totpChallengePanel').classList.remove('hidden');
      $('totpChallengeStatus').textContent='Введите код из приложения-аутентификатора.';
      $('totpChallengeCode').value='';
      $('totpChallengeCode').focus();
      return;
    }
    if(registering&&result.email_verification_required){
      $('accountEmail').value=email;
      $('accountPassword').value='';$('accountPasswordConfirm').value='';
      setAccountMode('login');
      $('accountStatus').textContent='Аккаунт создан. Проверьте почту и перейдите по ссылке подтверждения, затем войдите.';
      return;
    }
    if(typeof result.token!=='string'||!result.user?.email)throw new Error('Сервер вернул неполные данные аккаунта');
    localStorage.setItem('floxzert-cloud-token',result.token);
    const profile={
      email:result.user.email,name:result.user.name||'',
      language:$('accountLanguage').value,
      timezone:$('accountTimezone').value,
      plan:result.user.plan||'free',consent:true
    };
    localStorage.setItem('floxzert-account',JSON.stringify(profile));
    syncAccountOverview(profile);
    cloudSyncLoaded=true;
    queueCloudSyncState();
    syncTotpButtons(profile.totp_enabled);
    localStorage.setItem('floxzert-guest','false');
    enterAccount();
    $('accountName').value=profile.name;
    $('accountStatus').textContent=`Вход выполнен: ${profile.name||profile.email} · облачная синхронизация включена`;
    $('accountPassword').value='';$('accountPasswordConfirm').value='';
    captchaToken='';
    setAccountMode('login');
    updateAiAccess();
    await initializeProjectStorage();
    if(!apiReady)throw new Error('Вход выполнен, но облачный проект не загрузился. Локальная копия сохранена; проверьте подключение и повторите попытку.');
    loadAiProvider();
    notify(registering?'Аккаунт создан, проекты синхронизируются':'Вход выполнен, проекты синхронизируются');
  }
  if($('accountForm'))$('accountForm').onsubmit=async e=>{
    e.preventDefault();
    const submitButton=e.submitter||$('accountForm').querySelector('[type="submit"]');
    submitButton.disabled=true;
    try{
      if(cloudApiBase){
        await submitCloudAccount();
        return;
      }
      if(!$('accountConsent').checked)throw new Error('Нужно принять условия и политику конфиденциальности');
    const password=$('accountPassword').value,confirmation=$('accountPasswordConfirm').value;
    const previous=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    if(password||confirmation){
      if(password.length<10){throw new Error('Пароль должен содержать минимум 10 символов')}
      if(password!==confirmation)throw new Error('Пароли не совпадают');
    }else if(!previous?.credential)throw new Error('Укажите пароль минимум из 10 символов');
    let credential=previous?.credential;
    if(password)credential=await createLocalCredential(password);
    const profile={
      email:$('accountEmail').value.trim(),
      name:$('accountName').value.trim(),
      language:$('accountLanguage').value,
      timezone:$('accountTimezone').value,
      plan:$('accountPlan').value,
      consent:true,
      avatar:localStorage.getItem('floxzert-account-avatar')||'',
      credential
    };
    localStorage.setItem('floxzert-account',JSON.stringify(profile));
    syncAccountOverview(profile);
    localStorage.setItem('floxzert-guest','false');
    enterAccount();
    updateAiAccess();
    loadAiProvider();
    if(apiReady&&!cloudApiBase){
      fetch('/api/multiplayer/identity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:profile.email,name:profile.name,plan:profile.plan})})
        .then(response=>response.json()).then(result=>{if(result.user)multiplayerUserId=result.user.id}).catch(error=>console.warn('Multiplayer identity could not be registered',error));
    }
    const planLimits={free:'100 ИИ-токенов/день',creator:'500 ИИ-токенов/день',team:'2 000 ИИ-токенов/день'};
    $('accountStatus').textContent=`Локальный профиль: ${profile.name||profile.email||'без имени'} · ${planLimits[profile.plan]} · облачная синхронизация отключена`;
    $('accountPassword').value='';$('accountPasswordConfirm').value='';
    notify('Локальный профиль сохранён');
    }catch(error){
      notify(error.message||'Не удалось сохранить аккаунт');
      if(cloudApiBase&&localStorage.getItem('floxzert-cloud-token'))$('accountStatus').textContent='Вход выполнен, но облачная синхронизация не установлена. Локальная копия сохранена.';
      console.error('Account request failed',error);
    }finally{
      submitButton.disabled=false;
    }
  };
  $('accountModeToggle').onclick=()=>setAccountMode(accountMode==='register'?'login':'register');
  $('saveCloudProfile').onclick=async()=>{
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token'))return;
    const button=$('saveCloudProfile');button.disabled=true;
    try{
      if($('accountConsent').checked){
        await fetch('/api/auth/consent',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({terms:true,privacy:true})
        });
      }
      const response=await fetch('/api/auth/profile',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          name:$('accountName').value.trim(),
          avatar:localStorage.getItem('floxzert-account-avatar')||'',
          language:$('accountLanguage').value,
          timezone:$('accountTimezone').value
        })
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      const previous=JSON.parse(localStorage.getItem('floxzert-account')||'null')||{};
      const profile={...previous,...result.user};
      localStorage.setItem('floxzert-account',JSON.stringify(profile));
      syncAccountOverview(profile);
      queueCloudSyncState();
      $('accountStatus').textContent='Профиль сохранён и синхронизирован.';
      notify('Профиль сохранён');
    }catch(error){
      $('accountStatus').textContent=error.message||'Не удалось сохранить профиль.';
      console.error('Cloud profile save failed',error);
    }finally{button.disabled=false}
  };
  $('accountSsoContinue').onclick=async()=>{
    const email=$('accountEmail').value.trim(),button=$('accountSsoContinue');
    if(!cloudApiBase||!email){$('accountStatus').textContent='Укажите рабочий email для поиска корпоративного SSO.';return}
    if(!$('accountEmail').checkValidity()){$('accountEmail').reportValidity();return}
    const state=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    const returnTo=desktopLocalAI?'floxzert://oauth/complete':location.origin+location.pathname;
    const startUrl=`${cloudApiBase}/api/auth/sso/oidc/start?${new URLSearchParams({email,state,return_to:returnTo})}`;
    button.disabled=true;
    try{
      if(desktopLocalAI){
        localStorage.setItem('floxzert-oauth-state',state);
        await window.floxDesktop.startOAuth('oidc',startUrl);
      }else{
        sessionStorage.setItem('floxzert-oauth-state',state);
        location.assign(startUrl);
      }
    }catch(error){
      (desktopLocalAI?localStorage:sessionStorage).removeItem('floxzert-oauth-state');
      $('accountStatus').textContent=error.message||'Не удалось проверить корпоративный вход.';
      button.disabled=false;
    }
  };
  $('accountMagicLinkRequest').onclick=async()=>{
    const email=$('accountEmail').value.trim(),button=$('accountMagicLinkRequest');
    if(!cloudApiBase){$('accountStatus').textContent='Вход по ссылке недоступен без облачного API.';return}
    if(!$('accountEmail').checkValidity()){$('accountEmail').reportValidity();return}
    const state=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(desktopLocalAI)localStorage.setItem('floxzert-magic-state',state);
    button.disabled=true;
    $('accountStatus').textContent='Запрашиваем ссылку для входа…';
    try{
      const response=await fetch('/api/auth/magic-link/request',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,state})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('accountStatus').textContent=result.message||'Если подтверждённый аккаунт существует, ссылка для входа отправлена.';
    }catch(error){
      if(desktopLocalAI)localStorage.removeItem('floxzert-magic-state');
      $('accountStatus').textContent=error.message||'Не удалось запросить ссылку для входа.';
      console.error('Magic-link request failed',error);
    }finally{button.disabled=false}
  };
  $('accountEmailVerificationResend').onclick=async()=>{
    const email=$('accountEmail').value.trim(),button=$('accountEmailVerificationResend');
    if(!cloudApiBase){$('accountStatus').textContent='Подтверждение email недоступно без облачного API.';return}
    if(!$('accountEmail').checkValidity()){$('accountEmail').reportValidity();return}
    button.disabled=true;
    $('accountStatus').textContent='Отправляем письмо подтверждения…';
    try{
      const response=await fetch('/api/auth/email-verification/resend',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('accountStatus').textContent=result.message||'Если аккаунт существует и не подтверждён, письмо отправлено.';
    }catch(error){
      $('accountStatus').textContent=error.message||'Не удалось отправить письмо подтверждения.';
      console.error('Email verification resend failed',error);
    }finally{button.disabled=false}
  };
  $('accountPasswordResetRequest').onclick=async()=>{
    const email=$('accountEmail').value.trim(),button=$('accountPasswordResetRequest');
    if(!cloudApiBase){$('accountStatus').textContent='Сброс пароля недоступен без облачного API.';return}
    if(!$('accountEmail').checkValidity()){$('accountEmail').reportValidity();return}
    button.disabled=true;
    $('accountStatus').textContent='Отправляем ссылку для сброса пароля…';
    try{
      const response=await fetch('/api/auth/password-reset/request',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('accountStatus').textContent=result.message||'Если аккаунт существует, письмо со ссылкой отправлено.';
    }catch(error){
      $('accountStatus').textContent=error.message||'Не удалось запросить сброс пароля.';
      console.error('Password reset request failed',error);
    }finally{button.disabled=false}
  };
  $('confirmPasswordReset').onclick=async()=>{
    const password=$('resetPassword').value,confirmation=$('resetPasswordConfirm').value,button=$('confirmPasswordReset');
    if(password.length<10||password.length>128){$('passwordResetStatus').textContent='Пароль должен содержать от 10 до 128 символов';return}
    if(password!==confirmation){$('passwordResetStatus').textContent='Пароли не совпадают';return}
    if(!activePasswordResetToken){$('passwordResetStatus').textContent='Ссылка сброса отсутствует или истекла';return}
    button.disabled=true;$('passwordResetStatus').textContent='Сохраняем новый пароль…';
    try{
      const response=await fetch('/api/auth/password-reset/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({token:activePasswordResetToken,password})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      activePasswordResetToken='';$('resetPassword').value='';$('resetPasswordConfirm').value='';
      $('passwordResetPanel').classList.add('hidden');$('accountForm').classList.remove('hidden');$('accountProviderGrid').classList.remove('hidden');
      setAccountMode('login');$('accountStatus').textContent='Пароль изменён. Теперь войдите с новым паролем.';
    }catch(error){
      $('passwordResetStatus').textContent=error.message||'Не удалось изменить пароль.';
      console.error('Password reset confirmation failed',error);
    }finally{button.disabled=false}
  };
  $('cancelPasswordReset').onclick=()=>{
    activePasswordResetToken='';$('passwordResetPanel').classList.add('hidden');
    $('accountForm').classList.remove('hidden');$('accountProviderGrid').classList.remove('hidden');
    $('passwordResetStatus').textContent='';setAccountMode('login')
  };
  $('confirmTotpLogin').onclick=async()=>{
    const code=$('totpChallengeCode').value.trim(),button=$('confirmTotpLogin');
    if(!activeTotpChallenge||!code){$('totpChallengeStatus').textContent='Введите код подтверждения';return}
    button.disabled=true;$('totpChallengeStatus').textContent='Проверяем код…';
    try{
      const response=await fetch('/api/auth/2fa/confirm-login',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({challenge:activeTotpChallenge,code})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      activeTotpChallenge='';
      await completeMagicLogin(result);
      $('totpChallengePanel').classList.add('hidden');
      $('accountForm').classList.remove('hidden');
      $('accountProviderGrid').classList.remove('hidden');
    }catch(error){
      $('totpChallengeStatus').textContent=error.message||'Код 2FA недействителен.';
      console.error('Two-factor login failed',error);
    }finally{button.disabled=false}
  };
  $('cancelTotpLogin').onclick=()=>{
    activeTotpChallenge='';
    $('totpChallengePanel').classList.add('hidden');
    $('totpChallengeCode').value='';
    $('accountForm').classList.remove('hidden');
    $('accountProviderGrid').classList.remove('hidden');
    setAccountMode('login');
  };
  $('enableTotp').onclick=async()=>{
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')){$('accountStatus').textContent='Для настройки 2FA войдите в облачный аккаунт.';return}
    const button=$('enableTotp');button.disabled=true;
    try{
      const response=await fetch('/api/auth/2fa/setup',{
        method:'POST',headers:{'Content-Type':'application/json'},body:'{}'
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('totpSetupSecret').value=result.secret||'';
      $('totpBackupCodes').value=(result.backup_codes||[]).join('\n');
      $('totpSetupPanel').classList.remove('hidden');
      $('totpSetupStatus').textContent='Введите код приложения для подтверждения настройки.';
      $('totpSetupCode').value='';
    }catch(error){
      $('totpSetupStatus').textContent=error.message||'Не удалось создать настройку 2FA.';
      $('totpSetupPanel').classList.remove('hidden');
      console.error('TOTP setup failed',error);
    }finally{button.disabled=false}
  };
  $('copyTotpSecret').onclick=async()=>{
    try{await navigator.clipboard.writeText($('totpSetupSecret').value);$('totpSetupStatus').textContent='Секрет скопирован.'}
    catch(error){$('totpSetupStatus').textContent='Не удалось скопировать секрет.'}
  };
  $('confirmTotpSetup').onclick=async()=>{
    const code=$('totpSetupCode').value.trim(),button=$('confirmTotpSetup');
    if(!/^\d{6}$/.test(code)){$('totpSetupStatus').textContent='Введите 6 цифр из приложения';return}
    button.disabled=true;
    try{
      const response=await fetch('/api/auth/2fa/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('enableTotp').classList.add('hidden');
      $('disableTotp').classList.remove('hidden');
      $('totpSetupStatus').textContent='2FA включена. Сохраните резервные коды в надёжном месте.';
      notify('Двухфакторная аутентификация включена');
    }catch(error){
      $('totpSetupStatus').textContent=error.message||'Не удалось включить 2FA.';
    }finally{button.disabled=false}
  };
  $('cancelTotpSetup').onclick=()=>{
    $('totpSetupPanel').classList.add('hidden');
    $('totpSetupCode').value='';
  };
  $('disableTotp').onclick=async()=>{
    const code=window.prompt('Введите 6 цифр из приложения-аутентификатора для отключения 2FA');
    if(!code)return;
    try{
      const response=await fetch('/api/auth/2fa/disable',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.trim()})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      $('disableTotp').classList.add('hidden');
      $('enableTotp').classList.remove('hidden');
      $('accountStatus').textContent='Двухфакторная аутентификация отключена.';
      notify('2FA отключена');
    }catch(error){notify(error.message||'Не удалось отключить 2FA')}
  };
  document.querySelectorAll('.provider-button[data-provider]').forEach(button=>{
    const provider=button.dataset.provider,name=OAUTH_NAMES[provider],available=Boolean(cloudApiBase)&&(!desktopLocalAI||Boolean(window.floxDesktop?.startOAuth))&&floxConfig.oauth!==false;
    button.disabled=!available;
    button.textContent=available?`Войти через ${name}`:`${name} · настройте облачный API`;
    button.onclick=async()=>{
      button.disabled=true;
      try{
        let providers=null;
        try{const response=await fetch('/api/auth/providers');if(response.ok)providers=await response.json()}catch(error){console.warn('OAuth providers request failed',error)}
        if(!providers)throw new Error(`Сервер пока не поддерживает вход через ${name}: на backend нужны /api/auth/providers и /api/auth/oauth/${provider}/start (см. README)`);
        if(!providers[provider])throw new Error(`${name} не настроен на сервере: добавьте ключи ${name} в переменные окружения backend`);
        const state=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
        const returnTo=desktopLocalAI?'floxzert://oauth/complete':location.origin+location.pathname;
        const startUrl=`${cloudApiBase}/api/auth/oauth/${provider}/start?return_to=${encodeURIComponent(returnTo)}&state=${state}`;
        if(desktopLocalAI){
          localStorage.setItem('floxzert-oauth-state',state);
          await window.floxDesktop.startOAuth(provider,startUrl);
        }else{
          sessionStorage.setItem('floxzert-oauth-state',state);
          location.assign(startUrl);
        }
      }catch(error){
        (desktopLocalAI?localStorage:sessionStorage).removeItem('floxzert-oauth-state');
        notify(error.message);$('accountStatus').textContent=error.message;button.disabled=false;
      }
    };
  });
  $('accountLogout').onclick=async()=>{
    const button=$('accountLogout');
    button.disabled=true;
    try{
      const response=await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      localStorage.removeItem('floxzert-cloud-token');
      localStorage.removeItem('floxzert-cloud-expires-at');
      syncAccountOverview();
      multiplayerUserId=null;
      $('accountStatus').textContent='Вы вышли из облачного аккаунта; локальная копия проекта сохранена';
      setAccountMode('register');
      updateAiAccess();
      await initializeProjectStorage();
      notify('Вы вышли из аккаунта');
    }catch(error){
      notify(error.message||'Не удалось завершить сеанс на сервере');
      console.error('Cloud logout failed',error);
    }finally{
      button.disabled=false;
    }
  };
  document.querySelectorAll('[data-settings-tab]').forEach(button=>button.onclick=()=>{const tab=button.dataset.settingsTab;document.querySelectorAll('[data-settings-tab]').forEach(item=>item.classList.toggle('selected',item===button));
    $('settingsBody').classList.toggle('hidden',tab!=='features');
    $('themesView').classList.toggle('hidden',tab!=='themes');
    $('accountView').classList.toggle('hidden',tab!=='account');
    $('learningView').classList.toggle('hidden',tab!=='learning');
    $('shortcutsView').classList.toggle('hidden',tab!=='shortcuts');
    if(tab==='assistant'){if(!requireAiAccess())return;$('settingsModal').classList.add('hidden');$('assistantPanel').classList.remove('hidden') }
    if(tab==='features')renderFeatureCatalog();
    if(tab==='shortcuts')renderShortcutList();
    if(tab==='learning'){renderLearning();renderLearningResources();}
  });
  $('shortcutSearch').oninput=renderShortcutList;
  $('enableShortcuts').onclick=enableAvailableShortcuts;
  $('exportShortcutProfile').onclick=exportShortcutProfile;
  $('importShortcutProfile').onclick=()=>$('shortcutProfileFile').click();
  $('shortcutProfileFile').onchange=event=>{const file=event.target.files?.[0];if(file)importShortcutProfile(file)};
  $('resetShortcuts').onclick=()=>{if(!confirm('Сбросить все пользовательские сочетания и параметры к стандартным?'))return;settings.shortcuts={};settings.shortcut_enabled={};settings.shortcut_options={};recordingShortcut=null;clearPendingShortcutStates();save();renderShortcutList()};
  $('paletteSearch').oninput=()=>{paletteIndex=0;renderCommandPalette()};
  $('paletteModal').addEventListener('pointerdown',event=>{if(event.target===$('paletteModal'))$('paletteModal').classList.add('hidden')});
  document.querySelectorAll('.panel-tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.panel-tab').forEach(x=>x.classList.toggle('active',x===b));['properties','layers','assets'].forEach(x=>$(`${x}View`).classList.toggle('hidden',b.dataset.panel!==x))});
  const TOUR_STEPS=[
    ['#artboard','Холст','Это ваша сцена: всё нарисованное живёт здесь. Рисуйте мышью, пальцем или стилусом. Размер и цвет фона меняются в панели «Свойства».'],
    ['[data-tool="select"]','Выделение и перемещение (V)','Кликните по объекту, чтобы выбрать его, затем перетащите, растяните за маркеры или поверните. Ctrl или Cmd + клик добавляет объекты к выделению.'],
    ['[data-tool="brush"]','Кисть (B)','Свободное рисование плавной линией. Размер и нажим настраиваются в панели свойств; стилус реагирует на силу нажатия.'],
    ['[data-tool="pencil"]','Карандаш (N)','Тонкая точная линия для эскизов и контуров. Набросайте форму карандашом, а потом доработайте кистью.'],
    ['[data-tool="eraser"]','Ластик (E)','Стирает рисунок под курсором. Если стёрли лишнее, нажмите Ctrl+Z, и всё вернётся.'],
    ['[data-tool="fill"]','Заливка (G)','Кликните по фигуре или области, чтобы закрасить её выбранным цветом заливки.'],
    ['[data-tool="line"]','Линия (L)','Тяните от точки к точке. Удерживайте Shift, чтобы угол зафиксировался (0°, 45°, 90°) и линия вышла ровной.'],
    ['[data-tool="rect"]','Прямоугольник (R)','Тяните по холсту, чтобы создать фигуру. Shift делает стороны равными, и получается квадрат. Вариант со скруглёнными углами находится рядом.'],
    ['[data-tool="ellipse"]','Эллипс (O)','Рисуется как прямоугольник. С зажатым Shift получается идеальный круг.'],
    ['[data-tool="polygon"]','Многоугольники и звёзды','Выберите многоугольник, треугольник или звезду и тяните по холсту. Количество углов и скругление настраиваются в свойствах.'],
    ['[data-tool="text"]','Текст (T)','Кликните по холсту и напечатайте надпись. Шрифт, размер и цвет меняются в панели свойств.'],
    ['[data-tool="lasso"]','Лассо','Обведите объекты свободной линией, чтобы выделить их вместе, даже если они лежат вперемешку.'],
    ['[data-tool="polygonLasso"]','Полигональное выделение','Нажимайте по холсту, чтобы поставить вершины контура, затем замкните его. Подходит для точного выделения области по прямым сторонам.'],
    ['[data-tool="quick"]','Быстрое выделение','Проведите кистью по объектам, которые нужно выбрать. Размер кисти настраивается в панели инструмента; добавление и вычитание задаются режимом выделения.'],
    ['[data-tool="magic"]','Волшебная палочка','Щёлкните по похожей области, чтобы выделить её по цвету. Допуск цвета настраивается в свойствах инструмента.'],
    ['[data-tool="smartSplit"]','Вырезание и разделение объекта','Проведите кистью по объекту: вырезанная полоса станет отдельным объектом, а несвязанные оставшиеся части тоже можно будет двигать по отдельности. Несколько проходов позволяют получить больше двух фрагментов.'],
    ['[data-tool="cloneStamp"]','Штамп клонирования','Выберите изображение, удерживайте Alt и щёлкните по области-источнику, затем проведите по месту ретуши. Размер кисти настраивается в контекстной панели; мазки можно отменить или очистить в свойствах изображения.'],
    ['#brushMode','Ограничение мазка','Режимы «Только внутри» и «Только снаружи» ограничивают кисть маской выделенной фигуры, замкнутой области или альфой выбранного слоя.'],
    ['[data-tool="eyedropper"]','Пипетка','Кликните по любому месту холста, и его цвет станет текущим. Так легко подобрать точно такой же оттенок.'],
    ['[data-tool="blur"]','Размытие','Выберите инструмент и кликните по объекту, и он станет мягким. Силу задаёт радиус размытия в свойствах.'],
    ['#colorPickerButton','Цвета','Здесь выбираются цвета обводки и заливки. Меняйте цвет перед рисованием или у выделенного объекта: изменение применится сразу.'],
    ['#fillEnabled','Заливка и обводка','Включайте и отключайте заливку объекта. Толщина обводки фигур и линий настраивается рядом, в том числе при выключенной заливке.'],
    ['#fillOpacity','Прозрачность заливки','Меняйте непрозрачность внутренней заливки независимо от обводки и общей непрозрачности объекта. Без выделения значение станет настройкой для новых объектов.'],
    ['#strokeOpacity','Прозрачность обводки','Меняйте прозрачность контура независимо от заливки и общей прозрачности объекта. Без выделения значение станет настройкой для новых объектов.'],
    ['#objectOpacity','Прозрачность','Делает объект полупрозрачным: удобно для теней, дымки и стекла. У слоя есть собственная прозрачность.'],
    ['#gradientEnabled','Градиенты, тени и углы','Градиент плавно переходит между цветами: выберите тип, угол и остановки. Тень добавляет объём, а радиус скругления смягчает углы фигур.'],
    ['[data-panel="layers"]','Слои','Слой это отдельная прозрачная плёнка. Меняйте порядок и прозрачность слоёв, чтобы рисовать, не задевая остальное.'],
    ['#groupLayers','Группы','Объедините объекты в группу, чтобы двигать, поворачивать и менять размер всех сразу. Разгруппировать можно в любой момент.'],
    ['[data-panel="assets"]','Библиотека деталей','Выделите объекты, дайте набору имя и сохраните. Потом добавляйте деталь в любую сцену одним кликом.'],
    ['#undoButton','Отмена и повтор','Ctrl+Z отменяет последнее действие, Ctrl+Shift+Z или Ctrl+Y возвращает его. Можно смело экспериментировать.'],
    ['#gridToggle','Сетка и привязка','Сетка помогает выровнять объекты. Включите привязку, и фигуры со штрихами будут прилипать к узлам; шаг сетки меняется рядом.'],
    ['#zoomIn','Масштаб','Приближайте холст для тонкой работы и отдаляйте, чтобы увидеть всю сцену. Кнопка вписывания возвращает холст целиком.'],
    ['#addFrame','Кадры','Анимация это последовательность кадров. Добавляйте кадры и удаляйте ненужный кнопкой «🗑 Кадр»; содержимое и нумерация следующих кадров обновятся.'],
    ['#copyFrame','Копирование кадра','Переносит содержимое текущего кадра на следующий. Сдвигайте детали понемногу, и движение получится плавным.'],
    ['#addLayerKeyframe','Ключевые кадры','Ключевой кадр фиксирует состояние слоя: положение, размер, поворот. Между ключевыми кадрами движение можно достроить автоматически.'],
    ['#createMotionTween','Motion tween и easing','Автоматически рисует промежуточные кадры между ключевыми. Кривая easing определяет, едет ли объект равномерно, с разгоном или с торможением.'],
    ['#onionButton','Onion skin','Показывает бледные копии соседних кадров: видно, откуда движется объект, и рисовать плавнее.'],
    ['#playButton','Предпросмотр','Запускает анимацию. Скорость, зацикливание и диапазон повтора настраиваются рядом с таймлайном.'],
    ['#canvasHint','Подсказки и команды','Нажмите ? для подсказок. Ctrl+K открывает командную палитру: введите название действия и выполните его, не ища кнопку.'],
    ['#exportTop','Экспорт PNG','Скачивает текущую сцену картинкой. Масштаб экспорта от 1× до 4× делает изображение крупнее и чётче.'],
    ['#downloadProject','Сохранение проекта','Проект сохраняется в браузере автоматически. Кнопка .flosk скачивает его файлом, который можно импортировать обратно.'],
    ['#settingsButton','Настройки и состояние функций','В настройках собраны темы, аккаунт, облако, обучение, горячие клавиши, каталог дополнительных функций, сглаживание линий и настройки ИИ-ассистента. Каталог показывает статус модулей: переключатель не реализует функцию, если она помечена «в разработке». Геометрическое сглаживание работает локально, без нейросети и отправки данных.'],
    ['#openSocial','Сообщество и справка','В «Сообществе» проекты, друзья и общий тулбокс. В «Справке» ответы на частые вопросы. Это обучение можно повторить в «Настройки» → «Обучение».']
  ];
  const onboardingSteps=TOUR_STEPS.map(([selector,title,description])=>({selector,title,description}));
  const firstRunStepSelectors=[
    '#artboard','[data-tool="brush"]','[data-tool="fill"]','#fillEnabled','#fillOpacity','#strokeOpacity','#objectOpacity',
    '[data-tool="lasso"]','#addFrame','#copyFrame','#playButton'
  ];
  const firstRunSteps=onboardingSteps.filter(step=>firstRunStepSelectors.includes(step.selector));
  let activeTourSteps=onboardingSteps;
  const LEARN_AUTO=[
    ['[data-tool="eraser"]','Стереть ластиком'],['[data-tool="fill"]','Залить фигуру'],['[data-tool="cloneStamp"]','Ретушировать штампом'],['[data-tool="line"]','Провести линию'],
    ['[data-tool="ellipse"]','Создать эллипс'],['[data-tool="polygon"],[data-tool="star"],[data-tool="triangle"]','Создать многоугольник или звезду'],
    ['[data-tool="text"]','Добавить текст'],['[data-tool="lasso"]','Выделить лассо'],['[data-tool="eyedropper"]','Взять цвет пипеткой'],
    ['#gradientEnabled','Настроить градиент'],['#shadowEnabled','Добавить тень'],['#cornerRadius','Скруглить углы'],
    ['#addLayer','Создать слой'],['#groupLayers','Сгруппировать объекты'],['#saveCurrentAsset,#saveAsset','Сохранить деталь в библиотеку'],
    ['#undoButton','Отменить действие'],['#gridToggle','Включить сетку'],['#zoomIn,#zoomOut,#fitCanvas','Изменить масштаб'],
    ['#addFrame','Добавить кадр'],['#addLayerKeyframe,#addBlankKeyframe','Создать ключевой кадр'],['#createMotionTween','Запустить motion tween'],
    ['#onionButton','Включить onion skin'],['#playButton','Запустить предпросмотр'],['#exportTop','Экспортировать PNG'],
    ['#settingsButton','Открыть настройки'],['#openAssistant','Открыть ИИ-ассистента'],['#openSocial','Открыть сообщество']
  ];
  ['click','input'].forEach(type=>document.addEventListener(type,event=>{LEARN_AUTO.forEach(([selector,label])=>{if(event.target.closest&&event.target.closest(selector))markLearningComplete(label)})},true));
  function enterAccount(){
    localStorage.setItem('floxzert-welcome','seen');
    clearTourHighlights();
    ['welcomeModal','settingsModal'].forEach(id=>{if($(id))$(id).classList.add('hidden')});
    syncAccountOverview();
    markLearningComplete('Создать аккаунт или войти');
    if(localStorage.getItem('floxzert-cloud-token'))void loadCloudSyncState();
  }
  function enterGuestMode(){
    localStorage.removeItem('floxzert-cloud-token');
    localStorage.removeItem('floxzert-cloud-expires-at');
    localStorage.setItem('floxzert-guest','true');
    localStorage.setItem('floxzert-welcome','seen');
    if(!localStorage.getItem('floxzert-guest-id')){
      localStorage.setItem('floxzert-guest-id',crypto.randomUUID?crypto.randomUUID():`guest-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    }
    localStorage.setItem('floxzert-guest-created-at',localStorage.getItem('floxzert-guest-created-at')||new Date().toISOString());
    syncAccountOverview();
    markLearningComplete('Продолжить как гость');
  }
  function exportGuestBackup(){
    save();
    const snapshot={
      format:'FloxZertGuestBackup',
      format_version:1,
      exported_at:new Date().toISOString(),
      guest_id:localStorage.getItem('floxzert-guest-id')||'',
      project:typeof projectData==='function'?projectData():null,
      current_project_id:localStorage.getItem('floxzert-project-id')||null,
      preferences:Object.fromEntries(Array.from({length:localStorage.length},(_,index)=>{
        const key=localStorage.key(index);
        return [key,key?.startsWith('floxzert-')?localStorage.getItem(key):null];
      }).filter(([key,value])=>key?.startsWith('floxzert-')&&value!==null)),
    };
    const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download=`floxzert-guest-backup-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  if($('tourSkip'))$('tourSkip').onclick=()=>finishTour();
  if(cloudApiBase){
    if($('openLocalAccount'))$('openLocalAccount').textContent='Войти или создать аккаунт';
    const welcomeText=document.querySelector('#welcomeContent p');
    if(welcomeText)welcomeText.textContent='Создайте аккаунт или войдите, чтобы синхронизировать проекты между устройствами, либо продолжите как гость. Это окно показывается только один раз.';
  }
  let tourIndex=-1;
  function saveOnboardingProgress(stepIndex){
    try{
      localStorage.setItem('floxzert-onboarding-progress',JSON.stringify({
        step:stepIndex+1,total:activeTourSteps.length,completed:false
      }))
      queueCloudSyncState()
    }catch(error){console.warn('Could not save onboarding progress',error)}
  }
  function clearTourHighlights(){document.querySelectorAll('.tour-highlight').forEach(element=>element.classList.remove('tour-highlight'))}
  function showTourStep(index){
    tourIndex=Math.max(0,Math.min(activeTourSteps.length-1,index));clearTourHighlights();
    const step=activeTourSteps[tourIndex],target=document.querySelector(step.selector);
    $('welcomeContent').classList.add('hidden');$('tourPanel').classList.remove('hidden');
    $('tourProgressText').textContent=`Шаг ${tourIndex+1} из ${activeTourSteps.length}`;
    $('tourProgressBar').style.width=`${(tourIndex+1)/activeTourSteps.length*100}%`;
    $('tourTitle').textContent=step.title;$('tourDescription').textContent=step.description;
    $('tourBack').disabled=tourIndex===0;
    $('tourNext').textContent=tourIndex===activeTourSteps.length-1?'Готово':'Далее';
    saveOnboardingProgress(tourIndex);
    if(target){target.classList.add('tour-highlight');target.scrollIntoView?.({block:'nearest',behavior:'smooth'})}
  }
  function finishTour(){
    clearTourHighlights();
    localStorage.setItem('floxzert-welcome','seen');
    localStorage.setItem('floxzert-guest',localStorage.getItem('floxzert-guest')||'true');
    try{localStorage.setItem('floxzert-onboarding-progress',JSON.stringify({step:activeTourSteps.length,total:activeTourSteps.length,completed:true}))}catch(error){console.warn('Could not save completed onboarding',error)}
    queueCloudSyncState();
    markLearningComplete('Пройти приветственный гайд');
    $('welcomeModal').classList.add('hidden');
  }
  if($('continueGuest'))$('continueGuest').onclick=()=>{enterGuestMode();updateAiAccess();activeTourSteps=firstRunSteps;showTourStep(0)};
  if($('guestExportBackup'))$('guestExportBackup').onclick=()=>{exportGuestBackup();notify('Гостевая резервная копия экспортирована')};
  if($('guestImportBackup'))$('guestImportBackup').onclick=()=>$('guestBackupImport').click();
  if($('guestBackupImport'))$('guestBackupImport').onchange=event=>{
    const file=event.target.files?.[0];if(!file)return;
    const reader=new FileReader();
    reader.onerror=()=>notify('Не удалось прочитать гостевую резервную копию');
    reader.onload=()=>{
      try{
        const backup=JSON.parse(String(reader.result));
        if(backup.format!=='FloxZertGuestBackup'||backup.format_version!==1||!backup.project)throw new Error('Выбран файл не является гостевой резервной копией FloxZert');
        snapshot();applyProjectData(normalizeProjectFile({format:'FLOX',format_version:1,project:backup.project}));
        projectDirty=true;save();
        if(backup.preferences&&typeof backup.preferences==='object'){
          Object.entries(backup.preferences).forEach(([key,value])=>{
            if(key==='floxzert-guest'||key==='floxzert-cloud-token')return;
            if(typeof value==='string')localStorage.setItem(key,value);
          });
        }
        renderLayers();renderTimeline();render();
        notify('Гостевая резервная копия восстановлена');
      }catch(error){notify(error.message||'Не удалось восстановить резервную копию')}
      finally{event.target.value=''}
    };
    reader.readAsText(file);
  };
  if($('guestExit'))$('guestExit').onclick=()=>{
    enterGuestMode();
    localStorage.removeItem('floxzert-guest');
    localStorage.removeItem('floxzert-welcome');
    syncAccountOverview();
    $('welcomeModal').classList.remove('hidden');
    $('welcomeContent').classList.remove('hidden');
    $('tourPanel').classList.add('hidden');
    $('settingsModal').classList.add('hidden');
  };
  if($('openLocalAccount'))$('openLocalAccount').onclick=()=>{$('welcomeModal').classList.add('hidden');$('settingsModal').classList.remove('hidden');document.querySelector('[data-settings-tab="account"]').click()};
  function startFullGuide(){
    $('settingsModal').classList.add('hidden');
    $('welcomeContent').classList.add('hidden');$('tourPanel').classList.remove('hidden');
    activeTourSteps=onboardingSteps;$('welcomeModal').classList.remove('hidden');showTourStep(0)
  }
  if($('restartGuide'))$('restartGuide').onclick=startFullGuide;
  if($('openGuide'))$('openGuide').onclick=startFullGuide;
  $('tourBack').onclick=()=>showTourStep(tourIndex-1);
  $('tourNext').onclick=()=>{if(tourIndex>=activeTourSteps.length-1)finishTour();else showTourStep(tourIndex+1)};
  function syncAccountOverview(profileOverride=null){
    const profile=profileOverride||JSON.parse(localStorage.getItem('floxzert-account')||'null');
    const planLimits={free:'Бесплатный · 100 ИИ-токенов в день',creator:'Creator · 500 ИИ-токенов в день',team:'Team · 2 000 ИИ-токенов в день'};
    if($('accountPlanStatus'))$('accountPlanStatus').textContent=planLimits[profile?.plan||'free']||planLimits.free;
    if($('accountSyncStatus'))$('accountSyncStatus').textContent=localStorage.getItem('floxzert-cloud-token')
      ?'Облачная синхронизация включена'
      :cloudApiBase?'Не настроена · локальная копия сохранена':'Локальный режим · только на этом устройстве';
    const guestMode=localStorage.getItem('floxzert-guest')==='true';
    if($('guestModePanel'))$('guestModePanel').classList.toggle('hidden',!guestMode);
  }
  async function loadBillingUsage(){
    if(!cloudApiBase||!localStorage.getItem('floxzert-cloud-token')){
      if($('billingUsagePanel'))$('billingUsagePanel').classList.add('hidden');
      return;
    }
    if($('billingUsagePanel'))$('billingUsagePanel').classList.remove('hidden');
    try{
      const response=await fetch('/api/billing/plans');
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      const usage=result.usage||{};
      if($('billingUsageText'))$('billingUsageText').textContent=
        `${usage.plan==='free'?'Бесплатный':usage.plan==='creator'?'Creator':'Team'} · использовано ${usage.tokens||0} из ${usage.limit||0} ИИ-токенов сегодня · осталось ${usage.remaining||0}`;
      if(result.consent&&!result.consent.accepted)$('accountStatus').textContent='Нужны актуальные согласия с условиями и политикой конфиденциальности.';
    }catch(error){
      if($('billingUsageText'))$('billingUsageText').textContent=error.message||'Не удалось загрузить лимиты тарифа.';
    }
  }
  if($('loadBillingPlans'))$('loadBillingPlans').onclick=loadBillingUsage;
  function initializeAccountOnboarding(){
    syncAccountOverview();
    const timezoneSelect=$('accountTimezone');
    if(timezoneSelect){
      const zones=Intl.supportedValuesOf?Intl.supportedValuesOf('timeZone'):['UTC','Europe/Kyiv','Europe/Berlin','America/New_York','Asia/Tokyo'];
      timezoneSelect.replaceChildren();
      [...new Set(['UTC',Intl.DateTimeFormat().resolvedOptions().timeZone,...zones])].filter(Boolean).forEach(zone=>{
        const option=document.createElement('option');option.value=zone;option.textContent=zone.replaceAll('_',' ');timezoneSelect.appendChild(option);
      });
    }
    const savedProfile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    if(savedProfile){
      $('accountEmail').value=savedProfile.email||'';$('accountName').value=savedProfile.name||'';$('accountLanguage').value=savedProfile.language||'ru';if(savedProfile.timezone)timezoneSelect.value=savedProfile.timezone;$('accountPlan').value=savedProfile.plan||'free';$('accountConsent').checked=Boolean(savedProfile.consent);
      const avatar=savedProfile.avatar||localStorage.getItem('floxzert-account-avatar')||'';$('accountAvatarPreview').textContent=savedProfile.name?.trim()?.charAt(0)?.toUpperCase()||'A';$('accountAvatarPreview').style.backgroundImage=avatar?'url('+avatar+')':'';$('accountAvatarPreview').style.backgroundSize=avatar?'cover':'';$('accountAvatarPreview').style.backgroundPosition=avatar?'center':'';
      const planLimits={free:'100 ИИ-токенов/день',creator:'500 ИИ-токенов/день',team:'2 000 ИИ-токенов/день'};
      $('accountStatus').textContent=`Локальный профиль: ${savedProfile.name||savedProfile.email||'без имени'} · ${planLimits[savedProfile.plan||'free']} · облачная синхронизация отключена`;
    }
    if(cloudApiBase){
      const token=localStorage.getItem('floxzert-cloud-token');
      setAccountMode(token?'login':'register');
      if(token)void loadCloudSyncState();
      if(token)void loadBillingUsage();
      $('accountModeHint').textContent=desktopLocalAI
        ?'Аккаунты и проекты хранятся на сервере. Desktop подключается без CAPTCHA.'
        :turnstileSiteKey
          ?'Регистрация в веб-версии защищена Cloudflare Turnstile. Пароль никогда не сохраняется в браузере.'
          :'Владелец сервиса должен настроить Cloudflare Turnstile и адрес API перед веб-регистрацией.';
      if(token){
        fetch('/api/auth/me').then(async response=>{
          const result=await response.json();
          if(response.status===401){
            localStorage.removeItem('floxzert-cloud-token');
            setAccountMode('register');
            $('accountStatus').textContent='Сеанс истёк. Войдите снова для облачной синхронизации.';
            $('settingsModal').classList.remove('hidden');document.querySelector('[data-settings-tab="account"]')?.click();
            return;
          }
          if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
          const profile={
            email:result.user.email,name:result.user.name||'',
            language:savedProfile?.language||'ru',
            timezone:savedProfile?.timezone||'',
            plan:result.user.plan||'free',
            consent:Boolean(savedProfile?.consent),
            totp_enabled:Boolean(result.user.totp_enabled)
          };
          localStorage.setItem('floxzert-account',JSON.stringify(profile));
          syncAccountOverview(profile);
          $('accountName').value=profile.name||'';
          $('accountStatus').textContent=`Вход выполнен: ${profile.name||profile.email} · облачная синхронизация включена`;
        }).catch(error=>{
          console.error('Cloud account session could not be checked',error);
          $('accountStatus').textContent='Не удалось проверить облачный сеанс. Проверьте подключение к серверу.';
        });
      }else{
        $('accountStatus').textContent='Создайте аккаунт или войдите, чтобы синхронизировать проекты.';
      }
      initializeAccountCaptcha();
    }else{
      setAccountMode('register');
      $('accountModeHint').textContent='Облачный сервер пока не настроен. Сейчас профиль и проекты доступны локально на этом устройстве.';
    }
  }
  $('chooseAccountAvatar').onclick=()=>$('accountAvatar').click();
  $('accountAvatar').onchange=event=>{
    const file=event.target.files?.[0];if(!file)return;
    if(file.size>2*1024*1024){notify('Аватар должен быть меньше 2 МБ');event.target.value='';return}
    const reader=new FileReader();reader.onload=()=>{const avatar=String(reader.result);localStorage.setItem('floxzert-account-avatar',avatar);$('accountAvatarPreview').textContent='';$('accountAvatarPreview').style.backgroundImage=`url(${avatar})`;$('accountAvatarPreview').style.backgroundSize='cover';$('accountAvatarPreview').style.backgroundPosition='center';notify('Аватар готов к сохранению профиля')};reader.readAsDataURL(file);
  };
  initializeAccountOnboarding();
  const resetUrl=new URL(location.href),resetToken=resetUrl.searchParams.get('reset_token');
  if(resetToken){
    activePasswordResetToken=resetToken;
    resetUrl.searchParams.delete('reset_token');
    history.replaceState(null,'',resetUrl.pathname+(resetUrl.search?resetUrl.search:'')+resetUrl.hash);
    $('settingsModal').classList.remove('hidden');
    document.querySelector('[data-settings-tab="account"]').click();
    $('accountForm').classList.add('hidden');$('accountProviderGrid').classList.add('hidden');
    $('passwordResetPanel').classList.remove('hidden');
    $('passwordResetStatus').textContent='';
    if(!cloudApiBase)$('passwordResetStatus').textContent='Облачный API не настроен: откройте ссылку в опубликованной веб-версии.'
  }
  const verificationUrl=new URL(location.href),verificationToken=verificationUrl.searchParams.get('verify_token');
  if(verificationToken){
    verificationUrl.searchParams.delete('verify_token');
    history.replaceState(null,'',verificationUrl.pathname+(verificationUrl.search?verificationUrl.search:'')+verificationUrl.hash);
    $('welcomeModal').classList.add('hidden');
    $('settingsModal').classList.remove('hidden');
    document.querySelector('[data-settings-tab="account"]').click();
    $('accountStatus').textContent='Подтверждаем адрес электронной почты…';
    void (async()=>{
      if(!cloudApiBase)throw new Error('Облачный API не настроен: откройте ссылку в опубликованной веб-версии.');
      const response=await fetch('/api/auth/email-verification/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({token:verificationToken})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      if(typeof result.email==='string')$('accountEmail').value=result.email;
      setAccountMode('login');
      $('accountStatus').textContent='Email подтверждён. Теперь войдите в аккаунт.';
    })().catch(error=>{
      $('accountStatus').textContent=error.message||'Не удалось подтвердить email.';
      console.error('Email verification failed',error);
    });
  }
  const magicParams=new URLSearchParams(location.hash.replace(/^#/,''));
  const magicToken=magicParams.get('magic_token'),magicState=magicParams.get('magic_state');
  if(magicToken||magicState){
    history.replaceState(null,'',location.pathname+location.search);
    $('welcomeModal').classList.add('hidden');
    $('settingsModal').classList.remove('hidden');
    document.querySelector('[data-settings-tab="account"]').click();
    $('accountStatus').textContent='Проверяем ссылку для входа…';
    void (async()=>{
      if(!cloudApiBase)throw new Error('Облачный API не настроен: откройте ссылку в опубликованной веб-версии.');
      const response=await fetch('/api/auth/magic-link/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({token:magicToken,state:magicState})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      if(result.return_to==='desktop'){
        if(typeof result.code!=='string'||typeof result.state!=='string')throw new Error('Сервер вернул неполную ссылку Desktop');
        $('accountStatus').textContent='Возвращаемся в Desktop для завершения входа…';
        location.assign(`floxzert://magic/complete?code=${encodeURIComponent(result.code)}&state=${encodeURIComponent(result.state)}`);
        return;
      }
      await completeMagicLogin(result);
    })().catch(error=>{
      $('accountStatus').textContent=error.message||'Не удалось выполнить вход по ссылке.';
      console.error('Magic-link confirmation failed',error);
    });
  }
  updateAiAccess();
  oauthReturnPromise=consumeOAuthCallback(location.hash);
  window.floxDesktop?.onOAuthCallback(url=>{
    try{
      const callbackUrl=new URL(url);
      if(callbackUrl.protocol!=='floxzert:'||callbackUrl.hostname!=='oauth'||callbackUrl.pathname!=='/complete')throw new Error('Получена недопустимая ссылка входа');
      oauthReturnMessage='';
      oauthReturnPromise=consumeOAuthCallback(callbackUrl.hash,true);
      void (async()=>{
        await oauthReturnPromise;
        $('welcomeModal').classList.add('hidden');
        $('settingsModal').classList.remove('hidden');
        document.querySelector('[data-settings-tab="account"]').click();
        await initializeProjectStorage();
        loadAiProvider();
        document.querySelectorAll('.provider-button[data-provider]').forEach(button=>{button.disabled=!cloudApiBase||floxConfig.oauth===false});
        if(oauthReturnMessage)notify(oauthReturnMessage)
      })().catch(error=>{
        console.error('Desktop OAuth callback failed',error);
        notify(`Вход не выполнен: ${error.message}`)
      })
    }catch(error){
      console.error('Desktop OAuth callback rejected',error);
      notify(error.message)
    }
  });
  window.floxDesktop?.onMagicLinkCallback(url=>{
    void (async()=>{
      const callbackUrl=new URL(url);
      if(callbackUrl.protocol!=='floxzert:'||callbackUrl.hostname!=='magic'||callbackUrl.pathname!=='/complete'||callbackUrl.hash)throw new Error('Получена недопустимая ссылка входа');
      const entries=[...callbackUrl.searchParams.entries()];
      if(entries.length!==2||new Set(entries.map(([key])=>key)).size!==2||entries.some(([key])=>!['code','state'].includes(key)))throw new Error('В ссылке входа неверные параметры');
      const code=callbackUrl.searchParams.get('code'),state=callbackUrl.searchParams.get('state');
      const expected=localStorage.getItem('floxzert-magic-state');
      localStorage.removeItem('floxzert-magic-state');
      if(!expected||state!==expected)throw new Error('Вход отклонён: не совпал код проверки');
      if(!cloudApiBase)throw new Error('Облачный API не настроен');
      const response=await nativeFetch(`${cloudApiBase}/api/auth/oauth/exchange`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,state})
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);
      await completeMagicLogin(result);
      $('welcomeModal').classList.add('hidden');
      $('settingsModal').classList.remove('hidden');
      document.querySelector('[data-settings-tab="account"]').click();
    })().catch(error=>{
      console.error('Desktop magic-link callback failed',error);
      notify(`Вход по ссылке не выполнен: ${error.message||'ошибка авторизации'}`);
      $('settingsModal').classList.remove('hidden');
      document.querySelector('[data-settings-tab="account"]').click();
      $('accountStatus').textContent=error.message||'Не удалось выполнить вход по ссылке.';
    });
  });
  async function initializeMultiplayerIdentity(){
    if(!apiReady)return;
    const profile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
    if(!profile?.email)return;
    try{
      const response=await fetch('/api/multiplayer/identity',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:profile.email,name:profile.name||'',plan:profile.plan||'free'})});
      const result=await response.json();if(response.ok&&result.user)multiplayerUserId=result.user.id;
    }catch(error){console.warn('Could not initialize multiplayer identity',error)}
  }
  const savedSupportProfile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
  if(savedSupportProfile)$('supportName').value=savedSupportProfile.name||'';
  function syncBrushMaskControls(){
    settings.brush_mode=['normal','inside','outside'].includes(settings.brush_mode)?settings.brush_mode:'normal';
    settings.brush_mask_source=['selected_shape','closed_lines','layer_alpha'].includes(settings.brush_mask_source)?settings.brush_mask_source:'selected_shape';
    $('brushMode').value=settings.brush_mode;$('brushMaskSource').value=settings.brush_mask_source;
    $('brushMaskSourceRow').classList.toggle('hidden',settings.brush_mode==='normal');
    const layerSelect=$('brushMaskLayer'),previous=settings.brush_mask_layer;
    layerSelect.replaceChildren();
    layers.forEach(layer=>{const option=document.createElement('option');option.value=layer.id;option.textContent=layer.name;option.disabled=layer.visible===false;layerSelect.appendChild(option)});
    const selectedLayer=layers.find(layer=>layer.id===previous&&layer.visible!==false)
      ||layers.find(layer=>layer.id===activeLayer&&layer.visible!==false)
      ||layers.find(layer=>layer.visible!==false)
      ||layers[0];
    if(selectedLayer){settings.brush_mask_layer=selectedLayer.id;layerSelect.value=selectedLayer.id}
    $('brushMaskLayerRow').classList.toggle('hidden',settings.brush_mode==='normal'||settings.brush_mask_source!=='layer_alpha')
  }
  function syncEditorControls(){
    $('backgroundColor').value=settings.background_color||'#fbfaf7';
    settings.brush_size=Math.max(1,Math.min(80,Number(settings.brush_size)||8));settings.blur_radius=Math.max(1,Math.min(80,Number(settings.blur_radius)||8));
    settings.curve_smoothing=['off','manual','light','strong','geometry','curves','straight','auto','flox_ai'].includes(settings.curve_smoothing)?settings.curve_smoothing:'off';
    if(settings.curve_smoothing_enabled===true&&settings.curve_smoothing==='off')settings.curve_smoothing='light';
    settings.smoothing_sensitivity=Math.max(0,Math.min(100,Number(settings.smoothing_sensitivity)||0));
    settings.smoothing_jitter_threshold=Math.max(1,Math.min(30,Number(settings.smoothing_jitter_threshold)||6));
    const magicTolerance=Number(settings.magic_tolerance);
    settings.magic_tolerance=Number.isFinite(magicTolerance)?Math.max(0,Math.min(255,magicTolerance)):32;
    $('magicTolerance').value=settings.magic_tolerance;$('magicToleranceValue').textContent=String(settings.magic_tolerance);
    const quickSelectionSize=Number(settings.quick_selection_size);
    settings.quick_selection_size=Number.isFinite(quickSelectionSize)?Math.max(10,Math.min(200,quickSelectionSize)):48;
    $('quickSelectSize').value=settings.quick_selection_size;$('quickSelectSizeValue').textContent=`${settings.quick_selection_size} px`;
    const smartSplitSize=Number(settings.smart_split_size);
    settings.smart_split_size=Number.isFinite(smartSplitSize)?Math.max(4,Math.min(100,smartSplitSize)):24;
    $('smartSplitSize').value=settings.smart_split_size;$('smartSplitSizeValue').textContent=`${settings.smart_split_size} px`;
    settings.blur_type=['gaussian','motion','surface'].includes(settings.blur_type)?settings.blur_type:'gaussian';
    $('blurType').value=settings.blur_type;
    const fillOpacity=Number(settings.fill_opacity);
    settings.fill_opacity=Number.isFinite(fillOpacity)?Math.max(0,Math.min(100,fillOpacity)):100;
    const strokeOpacity=Number(settings.stroke_opacity);
    settings.stroke_opacity=Number.isFinite(strokeOpacity)?Math.max(0,Math.min(100,strokeOpacity)):100;
    const shapeStrokeWidth=Number(settings.shape_stroke_width);
    settings.shape_stroke_width=Number.isFinite(shapeStrokeWidth)?Math.max(0,Math.min(80,shapeStrokeWidth)):4;
    settings.fill_pattern=['none','dots','grid','stripes','checker'].includes(settings.fill_pattern)?settings.fill_pattern:'none';
    settings.fill_pattern_size=Math.max(8,Math.min(128,Number(settings.fill_pattern_size)||24));
    settings.fill_pattern_color=/^#[0-9a-f]{6}$/i.test(settings.fill_pattern_color||'')?settings.fill_pattern_color:'#e05d8a';
    const validSwatches=Array.isArray(settings.color_swatches)?settings.color_swatches.filter(color=>/^#[0-9a-f]{6}$/i.test(color)).slice(0,24):[];
    settings.color_swatches=validSwatches.length?validSwatches:['#f0a36b','#e05d8a','#20202a','#73c9a0','#579bea'];
    settings.color_history=Array.isArray(settings.color_history)?settings.color_history.filter(color=>/^#[0-9a-f]{6}$/i.test(color)).slice(0,16):[];
    renderColorSwatches();
    $('fillPattern').value=settings.fill_pattern;$('fillPatternSize').value=settings.fill_pattern_size;$('fillPatternColor').value=settings.fill_pattern_color;
    syncToolWidthControl();$('blurRadius').value=settings.blur_radius;$('strokeOpacity').value=settings.stroke_opacity;$('strokeOpacityValue').textContent=`${settings.stroke_opacity}%`;$('fillOpacity').value=settings.fill_opacity;$('fillOpacityValue').textContent=`${settings.fill_opacity}%`;syncBrushMaskControls();
    $('gridToggle').classList.toggle('active',settings.grid_enabled===true);$('gridToggle').setAttribute('aria-pressed',String(settings.grid_enabled===true));
    $('gridSize').value=String(settings.grid_size||100);$('gridSnap').checked=settings.grid_snap_enabled===true;
    $('gridDiagonals').checked=settings.grid_diagonals_enabled===true;
    $('previewQuality').value=settings.preview_quality||'balanced';$('smoothingEnabled').checked=settings.curve_smoothing_enabled===true;
    $('smoothingMode').value=settings.curve_smoothing;$('smoothingSensitivity').value=settings.smoothing_sensitivity;$('smoothingSensitivityValue').textContent=`${settings.smoothing_sensitivity}%`;
    $('smoothingJitter').value=settings.smoothing_jitter_threshold;$('smoothingJitterValue').textContent=`${settings.smoothing_jitter_threshold} px`;
    settings.frame_quality_scale=[1,2,3,4].includes(Number(settings.frame_quality_scale))?Number(settings.frame_quality_scale):1;
    settings.stroke_color=/^#[0-9a-f]{6}$/i.test(settings.stroke_color||'')?settings.stroke_color:'#f0a36b';
    settings.fill_color=/^#[0-9a-f]{6}$/i.test(settings.fill_color||'')?settings.fill_color:'#f0a36b';
    settings.shadow_color=/^#[0-9a-f]{6}$/i.test(settings.shadow_color||'')?settings.shadow_color:'#20202a';
    settings.shadow_enabled=settings.shadow_enabled===true;
    syncFrameQualityLabel();syncColors();syncSelectionPropertyControls()
  }
  const applyProjectDataBase=applyProjectData;
  applyProjectData=function(data){
    applyProjectDataBase(data);
    const savedSettings=data.settings||{};
    settings.background_color=data.background||savedSettings.background_color||'#fbfaf7';
    settings.grid_enabled=savedSettings.grid_enabled===true;
    settings.grid_size=[50,100,200,400].includes(Number(savedSettings.grid_size))?Number(savedSettings.grid_size):100;
    settings.grid_snap_enabled=savedSettings.grid_snap_enabled===true;
    settings.grid_diagonals_enabled=savedSettings.grid_diagonals_enabled===true;
    settings.preview_quality=['draft','balanced','high'].includes(savedSettings.preview_quality)?savedSettings.preview_quality:'balanced';
    settings.curve_smoothing_enabled=typeof savedSettings.curve_smoothing_enabled==='boolean'?savedSettings.curve_smoothing_enabled:(savedSettings.curve_smoothing||'off')!=='off';
    if(settings.curve_smoothing_enabled&&settings.curve_smoothing==='off')settings.curve_smoothing='light';
    syncEditorControls();
    applyPreviewQuality()
  };
  applyPreviewQuality();
  document.addEventListener('pointerdown',event=>{activeShortcutContext=getShortcutContext(event.target)},true);
  document.addEventListener('keydown',handleShortcutKey);
  document.addEventListener('keyup',releaseHeldShortcut);
  window.addEventListener('blur',()=>{activeShortcutContext='global';clearPendingShortcutStates()});
  window.addEventListener('beforeunload',()=>{if(projectDirty){try{localStorage.setItem('floxzert-project',JSON.stringify(projectData()))}catch(error){console.error('Emergency local save failed',error)}}});
  loadProjectPlugins();renderLayers();renderTimeline();render();applyZoom();renderFeatureCatalog();renderLearning();renderLearningResources();
  void (async()=>{
    await oauthReturnPromise;
    await initializeProjectStorage();
    if(!cloudApiBase)initializeMultiplayerIdentity();
    if(desktopLocalAI)void refreshDesktopLocalAIStatus();
    loadAiProvider();
    if(oauthReturnMessage)setTimeout(()=>{
      notify(oauthReturnMessage);
      if($('accountStatus')){
        const account=JSON.parse(localStorage.getItem('floxzert-account')||'null');
        $('accountStatus').textContent=localStorage.getItem('floxzert-cloud-token')&&account
          ?`Вход через аккаунт · ${account.name||account.email} · облако подключено`
          :oauthReturnMessage
      }
    },400)
  })();
  setInterval(()=>{
    if(!apiReady||!currentProjectId||saveInFlight||projectDirty||saveBlocked||document.hidden)return;
    fetch(`/api/projects/${encodeURIComponent(currentProjectId)}`).then(response=>response.json()).then(project=>{
      if(project.revision&&project.revision!==projectRevision&&project.data){
        projectRevision=project.revision;applyProjectData(project.data);render();renderLayers();renderTimeline();
        notify('Проект обновлён другим участником');
      }
    }).catch(error=>console.warn('Collaboration poll failed',error));
  },5000);
  const hasSession=Boolean(localStorage.getItem('floxzert-cloud-token'))||(localStorage.getItem('floxzert-guest')==='false'&&Boolean(localStorage.getItem('floxzert-account')));
  if(!hasSession&&!localStorage.getItem('floxzert-welcome'))$('welcomeModal').classList.remove('hidden');
  const savedProfile=JSON.parse(localStorage.getItem('floxzert-account')||'null');
  if(savedProfile&&!cloudApiBase){$('accountEmail').value=savedProfile.email||'';$('accountName').value=savedProfile.name||'';$('accountLanguage').value=savedProfile.language||'ru';$('accountStatus').textContent=`Локальный профиль: ${savedProfile.name||savedProfile.email||'без имени'} · облачная синхронизация отключена`}
  if(settings.theme)applyTheme(settings.theme);
})();
