(() => {
  const canvas = document.getElementById("renderCanvas");
  const status = document.getElementById("render-status");
  const modeLabel = document.getElementById("mode-label");
  const runButton = document.getElementById("run-button");
  const stopButton = document.getElementById("stop-button");
  const consolePanel = document.getElementById("console-panel");
  const consoleOutput = document.getElementById("console-output");
  const joystick = document.getElementById("joystick");
  const stick = document.getElementById("stick");
  const jumpButton = document.getElementById("jump-button");
  const joystickLabel = document.getElementById("joystick-label");
  const scriptEditor = document.getElementById("script-editor");
  const scriptEditorTitle = document.getElementById("script-editor-title");
  const scriptEditorKind = document.getElementById("script-editor-kind");
  const scriptSaveState = document.getElementById("script-save-state");
  const scriptSource = document.getElementById("script-source");
  const scriptHighlight = document.getElementById("script-highlight");
  const scriptGutter = document.getElementById("script-gutter");
  const scriptPosition = document.getElementById("script-position");
  let activeScriptId = null;
  let scriptDirty = false;
  const BABYLON = window.BABYLON;

  let engine;
  let scene;
  let camera;
  let gizmoManager = null;
  let transformMode = "move";
  let highlightLayer = null;
  let playerRoot;
  let playerCollider = null;
  let baseplateMesh = null;
  const physicsVelocities = new Map();
  let skyboxMesh = null;
  let ambientLight = null;
  let sunLight = null;
  const SKYBOX_IMAGE = "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcThyE3gdR2G4XzqDn8VHVIXB6rD0MkYhmxpHg&s";
  const BASEPLATE_TEXTURE = "https://devforum-uploads.s3.dualstack.us-east-2.amazonaws.com/uploads/original/5X/c/3/a/1/c3a185eb81a56c83d4a01ada286e7ce0c4bb05e0.png";
  let selectedObjectId = null;
  let gameSettings = { name: "Untitled Experience", description: "" };
  const objectStore = new Map();
  const serviceIds = ["Workspace","ReplicatedStorage","ServerStorage","ServerScriptService","StarterGui","StarterPack","StarterPlayer","Lighting","Players"];
  let objectSequence = 0;
  let importedMeshes = [];
  let animationGroups = [];
  let joystickPointer = null;
  let joystickVector = { x: 0, y: 0 };
  const touchPoints = new Map();
  let pinchDistance = 0;
  let lastFrame = performance.now();
  let mode = "editor";
  const GRAVITY = 22;
  let verticalVelocity = 0;
  let grounded = true;
  let smoothedMove = null;
  let clientCameraDistance = 8;
  let clientCameraYaw = 0;
  let clientCameraPitch = 0.32;
  const keys = new Set();

  function log(message, type = "info") {
    const line = document.createElement("div");
    line.className = "console-line" + (type === "error" ? " error" : "");
    line.textContent = "[" + new Date().toLocaleTimeString() + "] " + message;
    consoleOutput.append(line);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  function setMode(nextMode) {
    mode = nextMode;
    if (mode === "client" && highlightLayer) highlightLayer.removeAllMeshes();
    const client = mode === "client";
    modeLabel.textContent = client ? "Client" : "Editor";
    modeLabel.classList.toggle("client", client);
    runButton.hidden = client;
    stopButton.hidden = !client;
    document.body.classList.toggle("client-mode", client);
    jumpButton.hidden = !client;
    joystickLabel.textContent = client ? "Mover" : "Mover / voar";
    log(client ? "Modo Client iniciado." : "Modo Editor restaurado.");
  }

  function makeBaseplate() {
    const ground = BABYLON.MeshBuilder.CreateBox("Baseplate", {
      width: 256, height: 1, depth: 256
    }, scene);
    const bodyMaterial = new BABYLON.StandardMaterial("BaseplateSidesMaterial", scene);
    bodyMaterial.diffuseColor = new BABYLON.Color3(0.42, 0.42, 0.42);
    bodyMaterial.specularColor = BABYLON.Color3.Black();
    ground.material = bodyMaterial;

    const top = BABYLON.MeshBuilder.CreateGround("BaseplateTexture", {
      width: 256, height: 256, subdivisions: 1
    }, scene);
    top.parent = ground;
    top.position.y = 0.515;
    top.isPickable = false;
    const topMaterial = new BABYLON.StandardMaterial("BaseplateTextureMaterial", scene);
    topMaterial.diffuseColor = BABYLON.Color3.White();
    topMaterial.specularColor = BABYLON.Color3.Black();
    const texture = new BABYLON.Texture(BASEPLATE_TEXTURE, scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      () => log("Textura do Baseplate carregada."),
      () => log("Não foi possível carregar a textura do Baseplate.", "error"));
    texture.uScale = 32;
    texture.vScale = 32;
    texture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    topMaterial.diffuseTexture = texture;
    top.material = topMaterial;

    ground.isPickable = true;
    ground.checkCollisions = true;
    ground.metadata = { anchored: true, cantouch: true, canquery: true };
    baseplateMesh = ground;
    registerObject({ id: "baseplate", name: "Baseplate", className: "Part", parentId: "Workspace", mesh: ground,
      properties: { Color: "#808080", Anchored: true, CanCollide: true, CanTouch: true, CanQuery: true,
        Size: "256, 1, 256", Position: "0, 0, 0", Transparency: 0, Material: "Concrete" } });
  }

  function createSkybox() {
    skyboxMesh = BABYLON.MeshBuilder.CreateSphere("Skybox", { diameter: 900, segments: 32 }, scene);
    skyboxMesh.infiniteDistance = true;
    skyboxMesh.isPickable = false;
    skyboxMesh.renderingGroupId = 0;
    const material = new BABYLON.StandardMaterial("SkyboxMaterial", scene);
    material.backFaceCulling = false;
    material.disableLighting = true;
    material.diffuseColor = BABYLON.Color3.White();
    material.specularColor = BABYLON.Color3.Black();
    material.emissiveColor = BABYLON.Color3.White();
    material.diffuseTexture = new BABYLON.Texture(SKYBOX_IMAGE, scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      () => log("Skybox carregada."),
      () => log("Não foi possível carregar a imagem da skybox.", "error"));
    skyboxMesh.material = material;
  }

  function applyLightingSettings() {
    if (!ambientLight || !sunLight) return;
    const lighting = objectStore.get("Lighting")?.properties || {};
    const brightness = BABYLON.Scalar.Clamp(Number(lighting.Brightness ?? 1), 0, 3);
    const clockTime = BABYLON.Scalar.Clamp(Number(lighting.ClockTime ?? 14), 0, 24);
    const ambient = BABYLON.Color3.FromHexString(lighting.Ambient || "#ffffff");
    const outdoor = BABYLON.Color3.FromHexString(lighting.OutdoorAmbient || "#6b6b6b");
    const hourAngle = (clockTime - 12) * Math.PI / 12;
    const sunHeight = -Math.cos(hourAngle);
    const daylight = BABYLON.Scalar.Clamp((sunHeight + 0.15) / 0.8, 0, 1);
    ambientLight.intensity = brightness;
    ambientLight.diffuse = ambient;
    ambientLight.groundColor = outdoor;
    sunLight.direction = new BABYLON.Vector3(0.4, sunHeight, 0.35).normalize();
    sunLight.intensity = brightness * 1.1 * daylight;
  }

  function updateJoystick(event) {
    const rect = joystick.getBoundingClientRect();
    const radius = rect.width * 0.34;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    const scale = length > radius ? radius / length : 1;
    const x = dx * scale;
    const y = dy * scale;
    joystickVector = { x: x / radius, y: y / radius };
    stick.style.transform = "translate(" + x + "px," + y + "px)";
  }

  function resetJoystick() {
    joystickPointer = null;
    joystickVector = { x: 0, y: 0 };
    stick.style.transform = "translate(0,0)";
  }

  function bindJoystick() {
    joystick.addEventListener("pointerdown", event => {
      event.preventDefault();
      joystickPointer = event.pointerId;
      joystick.setPointerCapture(event.pointerId);
      updateJoystick(event);
    });
    joystick.addEventListener("pointermove", event => {
      if (event.pointerId === joystickPointer) updateJoystick(event);
    });
    joystick.addEventListener("pointerup", event => {
      if (event.pointerId === joystickPointer) resetJoystick();
    });
    joystick.addEventListener("pointercancel", resetJoystick);
  }

  function stepPartPhysics(deltaSeconds) {
    for (const item of objectStore.values()) {
      if (item.className !== "Part" || item.id === "baseplate" || !item.mesh || item.mesh.isDisposed()) continue;
      const mesh = item.mesh;
      if (mesh.metadata?.anchored !== false) continue;
      let velocity = physicsVelocities.get(item.id) || 0;
      velocity = Math.max(velocity - GRAVITY * deltaSeconds, -80);
      const previousY = mesh.position.y;
      if (mesh.checkCollisions) {
        mesh.moveWithCollisions(new BABYLON.Vector3(0, velocity * deltaSeconds, 0));
        if (velocity < 0 && mesh.position.y > previousY + velocity * deltaSeconds + 0.001) velocity = 0;
      } else {
        mesh.position.y += velocity * deltaSeconds;
      }
      physicsVelocities.set(item.id, velocity);
    }
  }

  function isPlayerSupported() {
    if (!playerCollider || playerCollider.isDisposed()) return false;
    const bottom = playerCollider.position.y - 2.6;
    const origin = new BABYLON.Vector3(playerCollider.position.x, bottom + 0.14, playerCollider.position.z);
    const ray = new BABYLON.Ray(origin, BABYLON.Vector3.Down(), 0.34);
    const hit = scene.pickWithRay(ray, mesh =>
      mesh !== playerCollider && mesh.checkCollisions && mesh.isEnabled()
    );
    if (!hit?.hit) return false;
    const normal = hit.getNormal(true);
    return Boolean(normal && normal.y > 0.45);
  }

  function movePlayer(deltaSeconds) {
    if (!playerRoot || !playerCollider) return;
    const forwardInput = -joystickVector.y + (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const sideInput = joystickVector.x + (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const yaw = clientCameraYaw;
    const forward = new BABYLON.Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
    const right = new BABYLON.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const desiredMovement = forward.scale(forwardInput).add(right.scale(sideInput));
    if (desiredMovement.lengthSquared() > 1) desiredMovement.normalize();
    if (!smoothedMove) smoothedMove = BABYLON.Vector3.Zero();
    const movementBlend = 1 - Math.exp(-10 * deltaSeconds);
    smoothedMove = BABYLON.Vector3.Lerp(smoothedMove, desiredMovement, movementBlend);
    if (smoothedMove.lengthSquared() < 0.0004 && desiredMovement.lengthSquared() === 0) {
      smoothedMove.set(0, 0, 0);
    }
    const moving = smoothedMove.lengthSquared() > 0.001;

    if (moving) {
      const targetYaw = Math.atan2(smoothedMove.x, smoothedMove.z);
      const currentYaw = playerRoot.rotation.y;
      const yawDelta = Math.atan2(Math.sin(targetYaw - currentYaw), Math.cos(targetYaw - currentYaw));
      playerRoot.rotation.y = currentYaw + yawDelta * (1 - Math.exp(-13 * deltaSeconds));
    }

    playerCollider.moveWithCollisions(smoothedMove.scale(WalkSpeed * deltaSeconds));
    if (verticalVelocity <= 0 && isPlayerSupported()) {
      grounded = true;
      verticalVelocity = 0;
    } else {
      grounded = false;
      verticalVelocity = Math.max(verticalVelocity - GRAVITY * deltaSeconds, -80);
      playerCollider.moveWithCollisions(new BABYLON.Vector3(0, verticalVelocity * deltaSeconds, 0));
      if (verticalVelocity <= 0 && isPlayerSupported()) {
        grounded = true;
        verticalVelocity = 0;
      }
    }

    updatePlayerAnimation(moving);
    const target = playerCollider.position.add(new BABYLON.Vector3(0, -0.4, 0));
    const horizontalDistance = Math.cos(clientCameraPitch) * clientCameraDistance;
    const offset = new BABYLON.Vector3(
      Math.sin(yaw) * horizontalDistance,
      Math.sin(clientCameraPitch) * clientCameraDistance,
      -Math.cos(yaw) * horizontalDistance
    );
    camera.position.copyFrom(target.add(offset));
    camera.setTarget(target);
  }

  const WalkSpeed = 16;
  let activeAnimation = null;

  function playPlayerAnimation(pattern, loop = true) {
    const next = animationGroups.find(group => pattern.test(group.name));
    if (!next || next === activeAnimation) return;
    for (const group of animationGroups) {
      group.stop();
      group.reset();
    }
    activeAnimation = next;
    next.start(loop, 1, next.from, next.to);
    log("Animação ativa: " + next.name);
  }

  function updatePlayerAnimation(moving) {
    if (verticalVelocity > 0.5) {
      playPlayerAnimation(/Jump$/i, false);
    } else if (verticalVelocity < -0.5 && !grounded) {
      playPlayerAnimation(/Fall$/i);
    } else if (!grounded) {
      playPlayerAnimation(/Jump$/i, false);
    } else if (moving) {
      playPlayerAnimation(keys.has("ShiftLeft") ? /RunAnim$/i : /WalkAnim$/i);
    } else {
      playPlayerAnimation(/Idle2$/i);
    }
  }

  function jump() {
    if (mode === "client" && grounded && playerRoot) {
      verticalVelocity = 8.5;
      grounded = false;
    }
  }

  function moveCamera(deltaSeconds) {
    if (!camera) return;
    const forwardInput = -joystickVector.y + (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const sideInput = joystickVector.x + (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const verticalInput = (keys.has("Space") ? 1 : 0) - (keys.has("ShiftLeft") ? 1 : 0);
    if (!forwardInput && !sideInput && !verticalInput) return;

    const forward = camera.getDirection(BABYLON.Vector3.Forward()).normalize();
    const right = camera.getDirection(BABYLON.Vector3.Right()).normalize();
    const movement = forward.scale(forwardInput).add(right.scale(sideInput));
    movement.y += verticalInput;
    if (movement.lengthSquared() > 1) movement.normalize();
    camera.position.addInPlace(movement.scale(18 * deltaSeconds));
  }

  async function createEngine() {
    if (navigator.gpu && BABYLON.WebGPUEngine) {
      try {
        const webgpu = new BABYLON.WebGPUEngine(canvas, { antialias: true });
        await webgpu.initAsync();
        log("Renderizador WebGPU ativo.");
        return webgpu;
      } catch (error) {
        log("WebGPU indisponível neste navegador. A usar WebGL.", "error");
      }
    }
    log("Renderizador WebGL ativo.");
    return new BABYLON.Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
  }

  async function createScene() {
    engine = await createEngine();
    scene = new BABYLON.Scene(engine);
    scene.clearColor = BABYLON.Color4.FromHexString("#555555ff");
    camera = new BABYLON.FreeCamera("EditorCamera", new BABYLON.Vector3(0, 13, -24), scene);
    camera.setTarget(new BABYLON.Vector3(0, 2, 0));
    camera.minZ = 0.1;
    camera.maxZ = 1000;
    camera.speed = 0.6;
    camera.angularSensibility = 3200;
    camera.touchAngularSensibility = 3200;
    camera.attachControl(canvas, true);
    scene.collisionsEnabled = true;
    highlightLayer = new BABYLON.HighlightLayer("SelectionHighlight", scene);
    highlightLayer.outerGlow = false;
    gizmoManager = new BABYLON.GizmoManager(scene);
    gizmoManager.usePointerToAttachGizmos = false;
    gizmoManager.positionGizmoEnabled = true;
    gizmoManager.scaleGizmoEnabled = true;
    gizmoManager.rotationGizmoEnabled = true;
    const rotationGizmo = gizmoManager.gizmos.rotationGizmo;
    if (rotationGizmo) {
      rotationGizmo.scaleRatio = 1.35;
      rotationGizmo.updateGizmoRotationToMatchAttachedMesh = true;
    }
    gizmoManager.gizmos.positionGizmo.scaleRatio = 1.55;
    gizmoManager.gizmos.scaleGizmo.scaleRatio = 1.35;
    gizmoManager.gizmos.positionGizmo.onDragEndObservable.add(syncTransformProperties);
    gizmoManager.gizmos.scaleGizmo.onDragEndObservable.add(syncTransformProperties);
    gizmoManager.gizmos.rotationGizmo.onDragEndObservable.add(syncTransformProperties);
    gizmoManager.positionGizmoEnabled = false;
    gizmoManager.scaleGizmoEnabled = false;
    camera.keysUp = [];
    camera.keysDown = [];
    camera.keysLeft = [];
    camera.keysRight = [];

    ambientLight = new BABYLON.HemisphericLight("Ambient", new BABYLON.Vector3(0, 1, 0), scene);
    sunLight = new BABYLON.DirectionalLight("Sun", new BABYLON.Vector3(-0.4, -1, 0.35), scene);
    createSkybox();
    applyLightingSettings();
    makeBaseplate();

    engine.runRenderLoop(() => {
      const now = performance.now();
      const delta = Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;
      if (mode === "client") movePlayer(delta);
      else moveCamera(delta);
      stepPartPhysics(delta);
      scene.render();
    });
    window.addEventListener("resize", () => engine.resize());
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      const direction = camera.getDirection(BABYLON.Vector3.Forward());
      const zoom = Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY) * 0.012, 3);
      if (mode === "client") clientCameraDistance = BABYLON.Scalar.Clamp(clientCameraDistance + zoom, 3, 18);
      else camera.position.addInPlace(direction.scale(zoom));
    }, { passive: false });
    canvas.addEventListener("pointerdown", event => {
      if (mode === "editor" && transformMode === "select") {
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * engine.getRenderWidth() / rect.width;
        const y = (event.clientY - rect.top) * engine.getRenderHeight() / rect.height;
        const pick = scene.pick(x, y, mesh => [...objectStore.values()].some(item => item.className === "Part" && item.mesh === mesh && item.properties.CanQuery !== false));
        if (pick?.hit && pick.pickedMesh) {
          const item = [...objectStore.values()].find(candidate => candidate.mesh === pick.pickedMesh);
          if (item) selectObject(item.id);
        }
      }
      if (mode === "client" || event.pointerType === "touch") {
        if (mode === "client") canvas.setPointerCapture(event.pointerId);
        touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touchPoints.size === 2) {
          const points = [...touchPoints.values()];
          pinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        }
      }
    });
    canvas.addEventListener("pointermove", event => {
      const previous = touchPoints.get(event.pointerId);
      if (!previous) return;
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (mode !== "client") return;
      if (touchPoints.size === 1) {
        clientCameraYaw -= dx * 0.006;
        clientCameraPitch = BABYLON.Scalar.Clamp(clientCameraPitch + dy * 0.004, -0.75, 1.05);
      } else if (touchPoints.size === 2) {
        const points = [...touchPoints.values()];
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        if (pinchDistance) clientCameraDistance = BABYLON.Scalar.Clamp(clientCameraDistance - (distance - pinchDistance) * 0.035, 3, 18);
        pinchDistance = distance;
      }
    });
    const clearTouch = event => {
      touchPoints.delete(event.pointerId);
      if (touchPoints.size < 2) pinchDistance = 0;
    };
    canvas.addEventListener("pointerup", clearTouch);
    canvas.addEventListener("pointercancel", clearTouch);
    status.textContent = "Baseplate | " + (engine.constructor.name.includes("WebGPU") ? "WebGPU" : "WebGL");
    log("Baseplate carregada.");
  }

  async function startClient() {
    if (mode === "client") return;
    runButton.disabled = true;
    runButton.textContent = "A iniciar…";
    try {
      const result = await BABYLON.SceneLoader.ImportMeshAsync(
        null, "./", "r6_roblox_noob_animated%20(1).glb", scene
      );
      importedMeshes = result.meshes;
      animationGroups = result.animationGroups || [];
      for (const mesh of importedMeshes) {
        mesh.isVisible = true;
        mesh.visibility = 1;
        const materials = mesh.material?.subMaterials || [mesh.material];
        for (const material of materials) {
          if (!material?.getActiveTextures) continue;
          for (const texture of material.getActiveTextures()) {
            texture.anisotropicFilteringLevel = Math.min(16, Math.max(1, engine.getCaps().maxAnisotropy || 1));
            if (texture.updateSamplingMode) {
              texture.updateSamplingMode(BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
            }
          }
        }
      }
      playerRoot = new BABYLON.TransformNode("PlayerRoot", scene);
      const rootMesh = result.meshes.find(mesh => mesh.name === "__root__") || result.meshes[0];
      if (rootMesh) {
        rootMesh.parent = playerRoot;
      }
      scene.render();
      let minY = Infinity;
      let maxY = -Infinity;
      for (const mesh of result.meshes) {
        if (!mesh.getBoundingInfo || mesh === rootMesh) continue;
        mesh.computeWorldMatrix(true);
        const bounds = mesh.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bounds.minimumWorld.y);
        maxY = Math.max(maxY, bounds.maximumWorld.y);
      }
      if (!Number.isFinite(minY)) minY = 0;
      if (!Number.isFinite(maxY)) maxY = 6;
      const modelHeight = Math.max(maxY - minY, 0.001);
      const modelScale = 5.2 / modelHeight;
      playerRoot.scaling.setAll(modelScale);
      playerCollider = BABYLON.MeshBuilder.CreateBox("PlayerCollider", { width: 1.6, height: 5.2, depth: 1.6 }, scene);
      playerCollider.isVisible = false;
      playerCollider.isPickable = false;
      playerCollider.checkCollisions = true;
      playerCollider.ellipsoid = new BABYLON.Vector3(0.8, 2.6, 0.8);
      playerCollider.position.set(0, 3.1, 0);
      playerRoot.parent = playerCollider;
      playerRoot.position.y = -2.6 - minY * modelScale;
      verticalVelocity = 0;
      grounded = true;
      smoothedMove = BABYLON.Vector3.Zero();
      addPlayerTag(playerCollider, 3.35);
      activeAnimation = null;
      if (animationGroups.length) {
        playPlayerAnimation(/Idle2$/i);
      } else {
        log("Modelo carregado sem grupos de animação.", "error");
      }
      for (const group of animationGroups) {
        log("Animação encontrada: " + (group.name || "Sem nome"));
      }
      clientCameraYaw = 0;
      clientCameraPitch = 0.32;
      clientCameraDistance = 8;
      camera.detachControl();
      const target = playerCollider.position.add(new BABYLON.Vector3(0, -0.4, 0));
      const horizontalDistance = Math.cos(clientCameraPitch) * clientCameraDistance;
      camera.position.set(
        Math.sin(clientCameraYaw) * horizontalDistance,
        target.y + Math.sin(clientCameraPitch) * clientCameraDistance,
        target.z - Math.cos(clientCameraPitch) * clientCameraDistance
      );
      camera.setTarget(playerCollider.position.add(new BABYLON.Vector3(0, -0.4, 0)));
      setMode("client");
      updateTransformGizmo();
      status.textContent = "Client | R6";
    } catch (error) {
      log("Falha ao carregar o personagem: " + (error.message || error), "error");
      console.error(error);
    } finally {
      runButton.disabled = false;
      runButton.textContent = "Run";
    }
  }

  function addPlayerTag(parent, height) {
    const plane = BABYLON.MeshBuilder.CreatePlane("PlayerTag", { width: 2.2, height: 0.62 }, scene);
    plane.parent = parent;
    plane.position.y = height;
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    plane.renderingGroupId = 1;
    plane.isPickable = false;
    plane.isVisible = true;
    plane.alwaysSelectAsActiveMesh = true;
    const texture = new BABYLON.DynamicTexture("PlayerTagTexture", { width: 512, height: 144 }, scene, true);
    texture.hasAlpha = true;
    const context = texture.getContext();
    context.clearRect(0, 0, 512, 144);
    context.fillStyle = "rgba(20,20,20,0.88)";
    context.beginPath();
    context.roundRect(8, 8, 496, 128, 24);
    context.fill();
    context.fillStyle = "#ffffff";
    context.font = "bold 58px Arial";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("GUEST", 256, 74);
    texture.update();
    const material = new BABYLON.StandardMaterial("PlayerTagMaterial", scene);
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
    material.useAlphaFromDiffuseTexture = true;
    material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    material.emissiveColor = new BABYLON.Color3(1, 1, 1);
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -2;
    plane.material = material;
  }

  function stopClient() {
    if (mode !== "client") return;
    for (const group of animationGroups) group.stop();
    animationGroups = [];
    activeAnimation = null;
    for (const mesh of importedMeshes) {
      if (mesh && !mesh.isDisposed()) mesh.dispose(false, true);
    }
    importedMeshes = [];
    if (playerCollider && !playerCollider.isDisposed()) playerCollider.dispose(false, true);
    else if (playerRoot && !playerRoot.isDisposed()) playerRoot.dispose(false, true);
    playerRoot = null;
    playerCollider = null;
    camera.attachControl(canvas, true);
    camera.position.set(0, 13, -24);
    camera.setTarget(new BABYLON.Vector3(0, 2, 0));
    setMode("editor");
    updateTransformGizmo();
    status.textContent = "Baseplate | " + (engine.constructor.name.includes("WebGPU") ? "WebGPU" : "WebGL");
  }


  function updateTextureVisual(item) {
    const parent = objectStore.get(item.parentId);
    if (!parent?.mesh || parent.className !== "Part" || parent.mesh.isDisposed()) {
      if (item.mesh && !item.mesh.isDisposed()) item.mesh.dispose();
      item.mesh = null;
      return;
    }

    const faces = {
      Bottom: { axis: "y", sign: -1, rotation: [Math.PI / 2, 0, 0] },
      Front: { axis: "z", sign: -1, rotation: [0, Math.PI, 0] },
      Down: { axis: "z", sign: 1, rotation: [0, 0, 0] },
      Left: { axis: "x", sign: -1, rotation: [0, -Math.PI / 2, 0] },
      Right: { axis: "x", sign: 1, rotation: [0, Math.PI / 2, 0] },
      Up: { axis: "y", sign: 1, rotation: [-Math.PI / 2, 0, 0] }
    };
    const face = faces[item.properties.Face] || faces.Front;
    const sx = Math.max(0.05, Math.abs(parent.mesh.scaling.x));
    const sy = Math.max(0.05, Math.abs(parent.mesh.scaling.y));
    const sz = Math.max(0.05, Math.abs(parent.mesh.scaling.z));
    const offset = 0.006;
    const worldDimensions = face.axis === "x" ? [sz * 2, sy * 2]
      : face.axis === "y" ? [sx * 2, sz * 2]
      : [sx * 2, sy * 2];

    if (!item.mesh || item.mesh.isDisposed()) {
      item.mesh = BABYLON.MeshBuilder.CreatePlane(item.id + "-surface", { size: 1 }, scene);
      item.mesh.parent = parent.mesh;
      item.mesh.isPickable = false;
      item.mesh.alwaysSelectAsActiveMesh = true;
      const material = new BABYLON.StandardMaterial(item.id + "-material", scene);
      material.disableLighting = true;
      material.backFaceCulling = false;
      material.useAlphaFromDiffuseTexture = true;
      material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
      material.specularColor = BABYLON.Color3.Black();
      material.emissiveColor = BABYLON.Color3.White();
      item.mesh.material = material;
      item.textureMaterial = material;
    }

    const positions = {
      x: [face.sign * (1 + offset), 0, 0],
      y: [0, face.sign * (1 + offset), 0],
      z: [0, 0, face.sign * (1 + offset)]
    };
    item.mesh.parent = parent.mesh;
    item.mesh.position.set(...positions[face.axis]);
    item.mesh.rotation.set(...face.rotation);
    item.mesh.scaling.set(2, 2, 1);
    item.mesh.isVisible = Boolean(item.properties.Enabled && item.properties.ImageData);

    const material = item.textureMaterial || item.mesh.material;
    material.alpha = 1 - BABYLON.Scalar.Clamp(Number(item.properties.ImageTransparency || 0), 0, 1);
    const tileSize = BABYLON.Scalar.Clamp(Number(item.properties.Size || 2), 0.1, 100);

    if (item.textureLoadToken) item.textureLoadToken++;
    else item.textureLoadToken = 1;
    const loadToken = item.textureLoadToken;

    if (material.diffuseTexture) {
      material.diffuseTexture.dispose();
      material.diffuseTexture = null;
    }
    if (!item.properties.ImageData) return;

    const image = new Image();
    image.onload = () => {
      if (item.textureLoadToken !== loadToken || !item.mesh || item.mesh.isDisposed()) return;
      const textureSize = 1024;
      const dynamicTexture = new BABYLON.DynamicTexture(item.id + "-image", { width: textureSize, height: textureSize }, scene, true);
      dynamicTexture.hasAlpha = true;
      dynamicTexture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
      dynamicTexture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
      const context = dynamicTexture.getContext();
      context.clearRect(0, 0, textureSize, textureSize);
      const aspect = image.width / image.height;
      const imageScale = Math.min(1, tileSize / Math.max(worldDimensions[0], worldDimensions[1]));
      const maxDrawSize = textureSize * imageScale;
      const drawWidth = aspect >= 1 ? maxDrawSize : maxDrawSize * aspect;
      const drawHeight = aspect >= 1 ? maxDrawSize / aspect : maxDrawSize;
      context.drawImage(image, (textureSize - drawWidth) / 2, (textureSize - drawHeight) / 2, drawWidth, drawHeight);
      dynamicTexture.update(false);
      if (material.diffuseTexture) material.diffuseTexture.dispose();
      material.diffuseTexture = dynamicTexture;
      item.mesh.isVisible = Boolean(item.properties.Enabled);
    };
    image.onerror = () => {
      if (item.textureLoadToken === loadToken) log("Não foi possível carregar a imagem " + (item.properties.ImageName || item.name) + ".", "error");
    };
    image.src = item.properties.ImageData;
  }

  function registerObject(object) {
    objectStore.set(object.id, object);
    return object;
  }

  function initializeServices() {
    for (const name of serviceIds) {
      const properties = name === "Lighting" ? { Brightness: 1, Ambient: "#ffffff", OutdoorAmbient: "#6b6b6b", ClockTime: 14 } : {};
      registerObject({ id: name, name, className: "Service", parentId: null, properties });
    }
  }

  function childrenOf(parentId) {
    return [...objectStore.values()].filter(item => item.parentId === parentId);
  }

  function renderExplorer() {
    const tree = document.getElementById("explorer-tree");
    tree.replaceChildren();
    const addRows = (parentId, depth) => {
      for (const item of childrenOf(parentId)) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "tree-row" + (item.id === selectedObjectId ? " selected" : "");
        row.style.setProperty("--depth", depth);
        const indent = document.createElement("span");
        indent.className = "tree-indent";
        const icon = document.createElement("span");
        icon.className = "tree-icon";
        const iconClasses = {
          Workspace: "ti-home", ReplicatedStorage: "ti-database", ServerStorage: "ti-archive",
          ServerScriptService: "ti-code", StarterGui: "ti-layout", StarterPack: "ti-backpack",
          StarterPlayer: "ti-user", Lighting: "ti-sun", Players: "ti-users", Part: "ti-cube",
          Folder: "ti-folder", Texture: "ti-photo", Model: "ti-box-multiple", Script: "ti-file-code",
          LocalScript: "ti-terminal-2", Weld: "ti-link", WeldConstraint: "ti-link"
        };
        const iconClass = iconClasses[item.name] || iconClasses[item.className] || "ti-circle";
        icon.innerHTML = '<i class="ti ' + iconClass + '" aria-hidden="true"></i>';
        const name = document.createElement("span");
        name.className = "tree-name";
        name.textContent = item.name;
        row.append(indent, icon, name);
        row.addEventListener("click", () => {
          selectObject(item.id);
          if (item.className === "Script" || item.className === "LocalScript") openScriptEditor(item);
        });
        row.addEventListener("contextmenu", event => {
          event.preventDefault();
          selectObject(item.id);
          const action = prompt("Escreve: rename ou delete");
          if (action === "rename") renameSelected();
          if (action === "delete") deleteSelected();
        });
        tree.append(row);
        addRows(item.id, depth + 1);
      }
    };
    addRows(null, 0);
  }

  function selectObject(id) {
    selectedObjectId = id;
    if (highlightLayer) {
      highlightLayer.removeAllMeshes();
      const selected = objectStore.get(id);
      if (selected?.className === "Part" && selected.mesh && !selected.mesh.isDisposed()) highlightLayer.addMesh(selected.mesh, new BABYLON.Color3(0.2, 0.55, 1));
    }
    const item = objectStore.get(id);
    renderExplorer();
    renderProperties(item);
    updateTransformGizmo();
  }

  function updateTransformGizmo() {
    if (!gizmoManager) return;
    const item = objectStore.get(selectedObjectId);
    const mesh = item?.mesh && !item.mesh.isDisposed() ? item.mesh : null;
    const canTransform = mode === "editor" && Boolean(mesh && item.className === "Part");
    document.getElementById("select-tool").classList.toggle("active", transformMode === "select");
    document.getElementById("move-tool").disabled = !canTransform;
    document.getElementById("size-tool").disabled = !canTransform;
    document.getElementById("rotate-tool").disabled = !canTransform;
    gizmoManager.positionGizmoEnabled = canTransform && transformMode === "move";
    gizmoManager.scaleGizmoEnabled = canTransform && transformMode === "size";
    gizmoManager.rotationGizmoEnabled = canTransform && transformMode === "rotate";
    gizmoManager.boundingBoxGizmoEnabled = false;
    gizmoManager.attachToMesh(canTransform ? mesh : null);
    document.getElementById("move-tool").classList.toggle("active", transformMode === "move");
    document.getElementById("size-tool").classList.toggle("active", transformMode === "size");
    document.getElementById("rotate-tool").classList.toggle("active", transformMode === "rotate");
  }

  function syncTransformProperties() {
    const item = objectStore.get(selectedObjectId);
    if (!item?.mesh) return;
    const mesh = item.mesh;
    const size = item.id === "baseplate"
      ? [256 * mesh.scaling.x, mesh.scaling.y, 256 * mesh.scaling.z]
      : [2 * mesh.scaling.x, 2 * mesh.scaling.y, 2 * mesh.scaling.z];
    item.properties.Position = [mesh.position.x, mesh.position.y, mesh.position.z].map(v => Number(v.toFixed(2))).join(", ");
    item.properties.Size = size.map(v => Number(v.toFixed(2))).join(", ");
    item.properties.Rotation = [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z].map(v => Number((v * 180 / Math.PI).toFixed(1))).join(", ");
    if (document.getElementById("properties-panel").classList.contains("open")) renderProperties(item);
  }

  function escapeCodeHtml(value) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function highlightLuau(code) {
    const keywords = new Set(["and","break","continue","do","else","elseif","end","export","false","for","function","if","in","local","nil","not","or","repeat","return","then","true","type","until","while"]);
    const builtins = new Set(["assert","collectgarbage","error","getmetatable","ipairs","next","pairs","pcall","print","rawequal","rawget","rawlen","rawset","select","setmetatable","tonumber","tostring","type","typeof","unpack","xpcall","warn","require"]);
    const globals = new Set(["game","workspace","script","task","math","string","table","os","coroutine","debug","utf8","buffer","plugin","shared","_G"]);
    const types = new Set(["Instance","Vector2","Vector3","CFrame","Color3","UDim","UDim2","BrickColor","Enum","RaycastParams","RaycastResult","TweenInfo","Random","DateTime","Region3","OverlapParams"]);
    const pattern = /\s+|--\[\[[\s\S]*?\]\]|--[^\n]*|\[\[[\s\S]*?\]\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_]*|[^\s]/gy;
    let output = "";
    let match;
    while ((match = pattern.exec(code))) {
      const token = match[0];
      let className = "";
      if (/^--/.test(token)) className = "luau-comment";
      else if (/^(["']|\[\[)/.test(token)) className = "luau-string";
      else if (/^\d/.test(token)) className = "luau-number";
      else if (/^[A-Za-z_]/.test(token)) {
        if (keywords.has(token)) className = "luau-keyword";
        else if (builtins.has(token)) className = "luau-builtin";
        else if (globals.has(token)) className = "luau-global";
        else if (types.has(token)) className = "luau-type";
      }
      const escaped = escapeCodeHtml(token);
      output += className ? '<span class="' + className + '">' + escaped + "</span>" : escaped;
    }
    return output || " ";
  }

  function refreshScriptEditor() {
    const code = scriptSource.value;
    scriptHighlight.innerHTML = highlightLuau(code);
    scriptGutter.textContent = Array.from({ length: code.split("\n").length }, (_, index) => index + 1).join("\n");
    scriptHighlight.style.transform = "translate(" + -scriptSource.scrollLeft + "px," + -scriptSource.scrollTop + "px)";
    scriptGutter.style.transform = "translateY(" + -scriptSource.scrollTop + "px)";
    const before = code.slice(0, scriptSource.selectionStart);
    const line = before.split("\n").length;
    const column = before.length - before.lastIndexOf("\n");
    scriptPosition.textContent = "Linha " + line + ", coluna " + column;
  }

  function openScriptEditor(item) {
    if (!item || !["Script", "LocalScript"].includes(item.className)) return;
    activeScriptId = item.id;
    scriptEditorTitle.textContent = item.name;
    scriptEditorKind.textContent = item.className + " · Luau";
    scriptSource.value = typeof item.properties.Source === "string" ? item.properties.Source : "";
    scriptDirty = false;
    scriptSaveState.textContent = item.properties.Source ? "Guardado" : "Novo script";
    scriptEditor.classList.add("open");
    scriptEditor.setAttribute("aria-hidden", "false");
    refreshScriptEditor();
  }

  function saveActiveScript() {
    if (!objectStore.has(activeScriptId)) return;
    const item = objectStore.get(activeScriptId);
    item.properties.Source = scriptSource.value;
    try {
      saveProject(false);
      scriptDirty = false;
      scriptSaveState.textContent = "Guardado";
    } catch (error) {
      scriptSaveState.textContent = "Erro ao guardar";
      log("Não foi possível guardar o script: " + error.message, "error");
    }
  }

  function closeScriptEditor() {
    if (scriptDirty && !confirm("Tens alterações por guardar. Queres fechar sem guardar?")) return;
    scriptEditor.classList.remove("open");
    scriptEditor.setAttribute("aria-hidden", "true");
    activeScriptId = null;
    scriptDirty = false;
    scriptSource.blur();
  }

  scriptSource.addEventListener("input", () => {
    scriptDirty = true;
    scriptSaveState.textContent = "Alterações por guardar";
    refreshScriptEditor();
  });
  scriptSource.addEventListener("scroll", refreshScriptEditor);
  scriptSource.addEventListener("click", refreshScriptEditor);
  scriptSource.addEventListener("keyup", refreshScriptEditor);
  scriptSource.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveActiveScript();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const start = scriptSource.selectionStart;
      const end = scriptSource.selectionEnd;
      if (event.shiftKey && start === end) {
        const lineStart = scriptSource.value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
        const spaces = scriptSource.value.slice(lineStart, start).match(/^ {1,2}/);
        if (spaces) {
          scriptSource.setRangeText("", lineStart, lineStart + spaces[0].length, "end");
          scriptSource.setSelectionRange(start - spaces[0].length, start - spaces[0].length);
        }
      } else {
        scriptSource.setRangeText("  ", start, end, "end");
      }
      scriptDirty = true;
      scriptSaveState.textContent = "Alterações por guardar";
      refreshScriptEditor();
      return;
    }
    if (event.key === "Enter" && scriptSource.selectionStart === scriptSource.selectionEnd) {
      const start = scriptSource.selectionStart;
      const lineStart = scriptSource.value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const line = scriptSource.value.slice(lineStart, start);
      const indent = (line.match(/^\s*/) || [""])[0];
      const extra = /(?:\bthen|\bdo|\bfunction\b|\{)\s*$/.test(line) ? "  " : "";
      event.preventDefault();
      scriptSource.setRangeText("\n" + indent + extra, start, start, "end");
      scriptDirty = true;
      scriptSaveState.textContent = "Alterações por guardar";
      refreshScriptEditor();
    }
  });
  document.getElementById("script-save").addEventListener("click", saveActiveScript);
  document.getElementById("script-close").addEventListener("click", closeScriptEditor);
  document.addEventListener("keydown", event => {
    if (scriptEditor.classList.contains("open") && event.key === "Escape") {
      event.preventDefault();
      closeScriptEditor();
    }
  });

  function propertyDefinitions(item) {
    const common = { Name: "text", Parent: "parent" };
    const types = {
      Part: { Color: "color", Anchored: "boolean", CanCollide: "boolean", CanTouch: "boolean", CanQuery: "boolean", Size: "vector", Position: "vector", Rotation: "vector", Transparency: "number", Material: "material" },
      Texture: { Enabled: "boolean", ImageTransparency: "number", Image: "image", Size: "number", Face: "face" },
      Script: { Enabled: "boolean", Runnable: "boolean" },
      LocalScript: { Enabled: "boolean", Runnable: "boolean" },
      Model: { PrimaryPart: "text" },
      WeldConstraint: { Enabled: "boolean", Part0: "text", Part1: "text" },
      Weld: { Enabled: "boolean", Part0: "text", Part1: "text", C0: "vector", C1: "vector" },
      Service: item.id === "Lighting" ? { Brightness: "number", Ambient: "color", OutdoorAmbient: "color", ClockTime: "number" } : {}
    };
    return { ...common, ...(types[item.className] || {}) };
  }

  function renderProperties(item) {
    const panel = document.getElementById("properties-panel");
    const list = document.getElementById("property-list");
    const title = document.getElementById("properties-title");
    list.replaceChildren();
    if (!item) {
      panel.classList.remove("open");
      return;
    }
    panel.classList.add("open");
    title.textContent = item.name + "  ·  " + item.className;
    for (const [key, type] of Object.entries(propertyDefinitions(item))) {
      const field = document.createElement("label");
      field.className = "property-field";
      field.textContent = key === "Image" ? "Escolher foto" : key;
      let input;
      if (type === "image") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mini-button";
        button.textContent = item.properties.ImageName || "Escolher foto";
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = "image/png,image/jpeg,image/webp";
        fileInput.hidden = true;
        button.addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 3 * 1024 * 1024) {
            log("Escolhe PNG, JPG ou WebP até 3 MB.", "error");
            fileInput.value = "";
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            item.properties.ImageData = String(reader.result);
            item.properties.ImageName = file.name;
            button.textContent = file.name;
            updateTextureVisual(item);
          };
          reader.onerror = () => log("Não foi possível ler a imagem.", "error");
          reader.readAsDataURL(file);
        });
        field.append(button, fileInput);
        list.append(field);
        continue;
      }
      if (type === "boolean") {
        input = document.createElement("select");
        for (const value of ["true","false"]) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value;
          input.append(option);
        }
        input.value = String(item.properties[key] ?? (key === "Enabled" || key === "Runnable" ? true : false));
      } else if (type === "parent") {
        input = document.createElement("select");
        for (const candidate of objectStore.values()) {
          if (candidate.id === item.id || candidate.className === "Part" && item.className === "Service" || item.className === "Texture" && candidate.className !== "Part") continue;
          const option = document.createElement("option");
          option.value = candidate.id;
          option.textContent = candidate.name;
          input.append(option);
        }
        input.value = item.parentId || "";
      } else if (type === "face") {
        input = document.createElement("select");
        for (const value of ["Bottom", "Front", "Down", "Left", "Right", "Up"]) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value;
          input.append(option);
        }
        input.value = item.properties[key] || "Front";
      } else if (type === "material") {
        input = document.createElement("select");
        for (const value of ["Plastic", "SmoothPlastic", "Concrete", "Wood", "Metal", "Grass", "Glass", "Neon"]) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value;
          input.append(option);
        }
        input.value = item.properties[key] || "Plastic";
      } else {
        input = document.createElement("input");
        input.type = type === "color" ? "color" : "text";
        input.value = key === "Name" ? item.name : String(item.properties[key] ?? "");
        if (type === "number") input.type = "number";
      }
      const update = () => {
        if (key === "Name") {
          item.name = input.value.trim() || item.name;
          if (item.mesh) item.mesh.name = item.name;
        } else if (key === "Parent") {
          if (input.value && !isDescendant(input.value, item.id)) {
            item.parentId = input.value;
            const parent = objectStore.get(input.value);
            if (item.mesh) item.mesh.parent = parent?.mesh || null;
            if (item.className === "Texture") updateTextureVisual(item);
          }
        } else {
          item.properties[key] = type === "boolean" ? input.value === "true" : input.value;
          applyProperty(item, key, item.properties[key]);
        }
        renderExplorer();
        title.textContent = item.name + "  ·  " + item.className;
      };
      input.addEventListener("change", update);
      if (type === "color" || type === "number" || type === "vector") input.addEventListener("input", update);
      field.append(input);
      list.append(field);
    }
  }

  function isDescendant(candidateId, itemId) {
    let current = objectStore.get(candidateId);
    while (current) {
      if (current.id === itemId) return true;
      current = objectStore.get(current.parentId);
    }
    return false;
  }

  function applyProperty(item, key, value) {
    if (item.className === "Texture") {
      updateTextureVisual(item);
      return;
    }
    if (item.id === "Lighting") {
      applyLightingSettings();
      return;
    }
    const mesh = item.mesh;
    if (!mesh || mesh.isDisposed()) return;
    if (key === "Color" && mesh.material) mesh.material.diffuseColor = BABYLON.Color3.FromHexString(value);
    if (key === "Anchored") {
      mesh.metadata = { ...(mesh.metadata || {}), anchored: value };
      if (value) physicsVelocities.delete(item.id);
      else physicsVelocities.set(item.id, 0);
    }
    if (key === "CanTouch") mesh.metadata = { ...(mesh.metadata || {}), cantouch: value };
    if (key === "CanQuery") {
      mesh.metadata = { ...(mesh.metadata || {}), canquery: value };
      mesh.isPickable = value;
    }
    if (key === "CanCollide") {
      mesh.checkCollisions = value;
      scene.collisionsEnabled = true;
    }
    if (key === "Transparency" && mesh.material) mesh.material.alpha = 1 - BABYLON.Scalar.Clamp(Number(value), 0, 1);
    if (key === "Material" && mesh.material) {
      const presets = {
        Plastic: { specular: 0.25, emissive: 0 },
        SmoothPlastic: { specular: 0.08, emissive: 0 },
        Concrete: { specular: 0.04, emissive: 0 },
        Wood: { specular: 0.12, emissive: 0 },
        Metal: { specular: 0.8, emissive: 0 },
        Grass: { specular: 0.02, emissive: 0 },
        Glass: { specular: 0.95, emissive: 0, alpha: 0.35 },
        Neon: { specular: 0.1, emissive: 0.8 }
      };
      const preset = presets[value] || presets.Plastic;
      mesh.material.specularColor = new BABYLON.Color3(preset.specular, preset.specular, preset.specular);
      mesh.material.emissiveColor = new BABYLON.Color3(preset.emissive, preset.emissive, preset.emissive);
      mesh.material.alpha = preset.alpha ?? (1 - Number(item.properties.Transparency || 0));
      mesh.visibility = 1;
    }
    if (key === "Position" || key === "Rotation") {
      const values = value.split(",").map(Number);
      if (values.length === 3 && values.every(Number.isFinite)) {
        if (key === "Position") mesh.position.set(...values);
        else mesh.rotation.set(...values.map(v => v * Math.PI / 180));
      }
    }
    if (key === "Size") {
      const values = value.split(",").map(Number);
      if (values.length === 3 && values.every(Number.isFinite)) {
        if (item.id === "baseplate") mesh.scaling.set(values[0] / 256, values[1], values[2] / 256);
        else mesh.scaling.set(values[0] / 2, values[1] / 2, values[2] / 2);
      }
    }
  }

  function createObject(className) {
    const selected = objectStore.get(selectedObjectId);
    if (className === "Texture" && selected?.className !== "Part") {
      log("Seleciona uma Part no Explorer antes de adicionar uma Texture.", "error");
      return;
    }
    const id = "object-" + (++objectSequence);
    const parentId = className === "Texture" ? selected.id : selected?.className === "Folder" ? selected.id : "Workspace";
    const object = { id, name: className === "Folder" ? "Nova Pasta" : className, className, parentId, properties: {} };
    if (className === "Part") {
      const mesh = BABYLON.MeshBuilder.CreateBox(id, { size: 2 }, scene);
      const material = new BABYLON.StandardMaterial(id + "-material", scene);
      material.diffuseColor = new BABYLON.Color3(0.65, 0.65, 0.65);
      mesh.material = material;
      mesh.position.y = 1;
      mesh.checkCollisions = true;
      mesh.ellipsoid = new BABYLON.Vector3(1, 1, 1);
      mesh.metadata = { anchored: true, cantouch: true, canquery: true };
      object.mesh = mesh;
      object.properties = { Color: "#a6a6a6", Anchored: true, CanCollide: true, CanTouch: true, CanQuery: true,
        Size: "2, 2, 2", Position: "0, 1, 0", Rotation: "0, 0, 0", Transparency: 0, Material: "Plastic" };
    } else if (className === "Script" || className === "LocalScript") {
      object.properties = { Enabled: true, Runnable: true, Source: "" };
    } else if (className === "Texture") {
      object.properties = { Enabled: true, ImageTransparency: 0, ImageData: "", ImageName: "", Size: 2, Face: "Front" };
    } else if (className === "Folder") {
      object.properties = {};
    } else if (className === "Model") {
      object.properties = { PrimaryPart: "" };
    } else if (className === "Weld" || className === "WeldConstraint") {
      object.properties = { Enabled: true, Part0: "", Part1: "" };
    }
    registerObject(object);
    if (className === "Texture") updateTextureVisual(object);
    selectObject(id);
    if (className === "Script" || className === "LocalScript") openScriptEditor(object);
    log(className + " criado" + (className === "Texture" ? " na Part selecionada." : " no Workspace."));
    return object;
  }

  function renameSelected() {
    const item = objectStore.get(selectedObjectId);
    if (!item || item.className === "Service") return;
    const name = prompt("Novo nome:", item.name);
    if (name && name.trim()) {
      item.name = name.trim();
      if (item.mesh) item.mesh.name = item.name;
      renderExplorer();
      renderProperties(item);
    }
  }

  function deleteSelected() {
    const item = objectStore.get(selectedObjectId);
    if (!item || item.className === "Service" || item.id === "baseplate") return;
    for (const child of childrenOf(item.id)) {
      selectedObjectId = child.id;
      deleteSelected();
    }
    if (item.mesh && !item.mesh.isDisposed()) item.mesh.dispose();
    objectStore.delete(item.id);
    selectedObjectId = null;
    renderExplorer();
    renderProperties(null);
  }

  function saveProject(downloadFile = true) {
    if (activeScriptId) {
      const activeScript = objectStore.get(activeScriptId);
      if (activeScript) activeScript.properties.Source = scriptSource.value;
      scriptDirty = false;
      if (scriptEditor.classList.contains("open")) scriptSaveState.textContent = "Guardado";
    }
    const payload = {
      format: "RoStudioPlace",
      formatVersion: 1,
      game: gameSettings,
      objects: [...objectStore.values()].map(({ id, name, className, parentId, properties }) => ({ id, name, className, parentId, properties })),
      savedAt: new Date().toISOString()
    };
    localStorage.setItem("rostudio-project", JSON.stringify(payload));
    if (downloadFile) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = (gameSettings.name || "RoStudio").replace(/[^a-z0-9-_ ]/gi, "").trim().replace(/\s+/g, "-") + ".rbxl";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    log(downloadFile ? "Projeto guardado e exportado como .rbxl." : "Projeto guardado localmente.");
  }

  function loadLocalProject() {
    try {
      const raw = localStorage.getItem("rostudio-project");
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data.format !== "RoStudioPlace" || data.formatVersion !== 1) return;
      gameSettings = data.game || gameSettings;
      for (const saved of data.objects || []) {
        const sequenceMatch = /^object-(\d+)$/.exec(saved.id);
        if (sequenceMatch) objectSequence = Math.max(objectSequence, Number(sequenceMatch[1]));
        const existing = objectStore.get(saved.id);
        if (existing) {
          existing.name = saved.name;
          existing.parentId = saved.parentId;
          existing.properties = saved.properties || {};
          if (existing.mesh) for (const [key, value] of Object.entries(existing.properties)) applyProperty(existing, key, value);
        } else if (saved.className !== "Service") {
          const item = { ...saved, mesh: null };
          if (saved.className === "Part") {
            const mesh = BABYLON.MeshBuilder.CreateBox(saved.id, { size: 2 }, scene);
            const material = new BABYLON.StandardMaterial(saved.id + "-material", scene);
            mesh.material = material;
            item.mesh = mesh;
            for (const [key, value] of Object.entries(item.properties)) applyProperty(item, key, value);
          }
          objectStore.set(item.id, item);
        }
      }
      for (const item of objectStore.values()) if (item.className === "Texture") updateTextureVisual(item);
      document.getElementById("game-name").value = gameSettings.name;
      document.getElementById("game-description").value = gameSettings.description;
      renderExplorer();
    } catch (error) {
      log("Não foi possível carregar o projeto local: " + error.message, "error");
    }
  }

  document.getElementById("select-tool").addEventListener("click", () => {
    transformMode = "select";
    updateTransformGizmo();
  });
  document.getElementById("move-tool").addEventListener("click", () => {
    transformMode = "move";
    updateTransformGizmo();
  });
  document.getElementById("size-tool").addEventListener("click", () => {
    transformMode = "size";
    updateTransformGizmo();
  });
  document.getElementById("rotate-tool").addEventListener("click", () => {
    transformMode = "rotate";
    updateTransformGizmo();
  });
  document.getElementById("console-button").addEventListener("click", () => {
    consolePanel.classList.toggle("open");
  });
  runButton.addEventListener("click", startClient);
  stopButton.addEventListener("click", stopClient);
  jumpButton.addEventListener("pointerdown", event => { event.preventDefault(); jump(); });
  window.addEventListener("keydown", event => { if (event.code === "Space" && mode === "client") jump(); });
  window.addEventListener("keydown", event => {
    keys.add(event.code);
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => { keys.clear(); resetJoystick(); });
  bindJoystick();

  initializeServices();
  document.getElementById("settings-button").addEventListener("click", () => document.getElementById("settings-dialog").classList.add("open"));
  document.getElementById("cancel-settings").addEventListener("click", () => document.getElementById("settings-dialog").classList.remove("open"));
  document.getElementById("save-settings").addEventListener("click", () => {
    gameSettings.name = document.getElementById("game-name").value.trim() || "Untitled Experience";
    gameSettings.description = document.getElementById("game-description").value;
    localStorage.setItem("rostudio-game-settings", JSON.stringify(gameSettings));
    document.getElementById("settings-dialog").classList.remove("open");
    saveProject();
  });
  document.getElementById("explorer-button").addEventListener("click", () => document.getElementById("explorer-panel").classList.toggle("open"));
  document.getElementById("close-explorer").addEventListener("click", () => document.getElementById("explorer-panel").classList.remove("open"));
  document.getElementById("close-properties").addEventListener("click", () => document.getElementById("properties-panel").classList.remove("open"));
  document.getElementById("save-project").addEventListener("click", saveProject);
  document.getElementById("exit-editor").addEventListener("click", () => {
    if (mode === "client") stopClient();
    saveProject(false);
    window.location.href = "start.html";
  });
  document.getElementById("rename-object").addEventListener("click", renameSelected);
  document.getElementById("delete-object").addEventListener("click", deleteSelected);
  const addMenu = document.getElementById("add-menu");
  document.getElementById("add-object").addEventListener("click", () => addMenu.classList.toggle("open"));
  addMenu.querySelectorAll("[data-create]").forEach(button => {
    button.addEventListener("click", () => {
      createObject(button.dataset.create);
      addMenu.classList.remove("open");
      document.getElementById("explorer-panel").classList.add("open");
    });
  });
  document.addEventListener("pointerdown", event => {
    if (!addMenu.contains(event.target) && event.target.id !== "add-object") addMenu.classList.remove("open");
  });
  window.RoStudioMCP = {
    async execute(command) {
      const args = command.args || {};
      const allowedParent = parentId => {
        if (!parentId) return true;
        const parent = objectStore.get(parentId);
        return Boolean(parent && ["Service", "Folder", "Model"].includes(parent.className));
      };
      const applyParentAndName = (item, name, parentId) => {
        if (name !== undefined) item.name = String(name).trim().slice(0, 80) || item.name;
        if (parentId) {
          if (!allowedParent(parentId) || parentId === item.id || isDescendant(parentId, item.id)) {
            throw new Error("Parent inválido.");
          }
          item.parentId = parentId;
          if (item.mesh) item.mesh.parent = objectStore.get(parentId)?.mesh || null;
        }
        if (item.mesh) item.mesh.name = item.name;
      };
      const lastCreated = () => [...objectStore.values()].filter(item => item.id.startsWith("object-")).at(-1);
      switch (command.name) {
        case "add_object": {
          if (!["Part", "Folder", "Model"].includes(args.className)) throw new Error("Tipo de objeto não permitido.");
          if (args.parentId && !allowedParent(args.parentId)) throw new Error("Parent inválido.");
          createObject(args.className);
          const item = lastCreated();
          if (!item) throw new Error("O objeto não foi criado.");
          applyParentAndName(item, args.name, args.parentId);
          const allowed = { position: "Position", size: "Size", color: "Color", anchored: "Anchored", canCollide: "CanCollide" };
          for (const [input, property] of Object.entries(allowed)) {
            if (args[input] === undefined) continue;
            const value = args[input];
            if (input === "position" || input === "size") {
              if (typeof value !== "string" || !value.split(",").map(Number).every(Number.isFinite) || value.split(",").length !== 3) throw new Error("Valor XYZ inválido.");
              item.properties[property] = value;
            } else if (input === "color") {
              if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Cor hexadecimal inválida.");
              item.properties[property] = value;
            } else {
              if (typeof value !== "boolean") throw new Error("A propriedade " + input + " tem de ser true ou false.");
              item.properties[property] = value;
            }
            applyProperty(item, property, item.properties[property]);
          }
          renderExplorer();
          renderProperties(item);
          return { success: true, id: item.id, name: item.name, className: item.className, parentId: item.parentId };
        }
        case "create_script": {
          if (!["Script", "LocalScript"].includes(args.className)) throw new Error("Tipo de script inválido.");
          if (args.parentId && !allowedParent(args.parentId)) throw new Error("Parent inválido.");
          if (args.source !== undefined && (typeof args.source !== "string" || args.source.length > 20000)) throw new Error("Source inválido ou demasiado grande.");
          createObject(args.className);
          const item = lastCreated();
          applyParentAndName(item, args.name, args.parentId);
          item.properties.Source = args.source || "";
          if (activeScriptId === item.id) {
            scriptSource.value = item.properties.Source;
            scriptSource.dispatchEvent(new Event("input", { bubbles: true }));
          }
          renderExplorer();
          renderProperties(item);
          return { success: true, id: item.id, name: item.name, className: item.className, sourceSaved: true, executed: false };
        }
        case "launch_game":
          await startClient();
          return { success: mode === "client", mode };
        case "stop_game":
          stopClient();
          return { success: mode === "editor", mode };
        case "list_objects":
          return { objects: [...objectStore.values()].map(item => ({
            id: item.id, name: item.name, className: item.className, parentId: item.parentId
          })) };
        case "save_project":
          saveProject(false);
          return { success: true, savedLocally: true, format: "RoStudioPlace" };
        case "list_places":
          return { places: [{ id: "rostudio-place-1", name: gameSettings.name, isCurrent: true, idType: "RoStudio internal ID, not a Roblox PlaceId" }] };
        default:
          throw new Error("Ferramenta desconhecida.");
      }
    }
  };

  createScene().then(() => {
    loadLocalProject();
    renderExplorer();
    const savedSettings = localStorage.getItem("rostudio-game-settings");
    if (savedSettings) {
      try { gameSettings = { ...gameSettings, ...JSON.parse(savedSettings) }; } catch {}
    }
  }).catch(error => {
    status.textContent = "Erro ao iniciar o motor";
    log("Falha ao iniciar Babylon.js: " + (error.message || error), "error");
    console.error(error);
  });
})();
