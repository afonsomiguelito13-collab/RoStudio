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
  const BABYLON = window.BABYLON;

  let engine;
  let scene;
  let camera;
  let playerRoot;
  let importedMeshes = [];
  let animationGroups = [];
  let joystickPointer = null;
  let joystickVector = { x: 0, y: 0 };
  const touchPoints = new Map();
  let pinchDistance = 0;
  let lastFrame = performance.now();
  let mode = "editor";
  let playerGroundY = 0;
  let verticalVelocity = 0;
  let grounded = true;
  let clientCameraDistance = 8;
  let clientCameraYaw = 0;
  let clientCameraPitch = 0.18;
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
    const client = mode === "client";
    modeLabel.textContent = client ? "Client" : "Editor";
    modeLabel.classList.toggle("client", client);
    runButton.hidden = client;
    stopButton.hidden = !client;
    jumpButton.hidden = !client;
    joystickLabel.textContent = client ? "Mover" : "Mover / voar";
    log(client ? "Modo Client iniciado." : "Modo Editor restaurado.");
  }

  function makeBaseplate() {
    const ground = BABYLON.MeshBuilder.CreateGround("Baseplate", {
      width: 256, height: 256, subdivisions: 1
    }, scene);
    const material = new BABYLON.StandardMaterial("BaseplateMaterial", scene);
    material.diffuseColor = BABYLON.Color3.FromHexString("#808080");
    material.specularColor = BABYLON.Color3.Black();
    ground.material = material;
    ground.isPickable = false;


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

  function movePlayer(deltaSeconds) {
    if (!playerRoot) return;
    const forwardInput = -joystickVector.y + (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const sideInput = joystickVector.x + (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const yaw = clientCameraYaw;
    const forward = new BABYLON.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new BABYLON.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const movement = forward.scale(forwardInput).add(right.scale(sideInput));
    if (movement.lengthSquared() > 1) movement.normalize();
    if (movement.lengthSquared() > 0.001) playerRoot.rotation.y = Math.atan2(movement.x, movement.z);
    playerRoot.position.addInPlace(movement.scale(7 * deltaSeconds));
    verticalVelocity -= 22 * deltaSeconds;
    playerRoot.position.y += verticalVelocity * deltaSeconds;
    if (playerRoot.position.y <= playerGroundY) {
      playerRoot.position.y = playerGroundY;
      verticalVelocity = 0;
      grounded = true;
    }
    const target = playerRoot.position.add(new BABYLON.Vector3(0, 2.2, 0));
    const offset = new BABYLON.Vector3(Math.sin(yaw) * clientCameraDistance, 2.2 + clientCameraPitch * 5, -Math.cos(yaw) * clientCameraDistance);
    camera.position.copyFrom(target.add(offset));
    camera.setTarget(target);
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
    camera.keysUp = [];
    camera.keysDown = [];
    camera.keysLeft = [];
    camera.keysRight = [];

    const ambient = new BABYLON.HemisphericLight("Ambient", new BABYLON.Vector3(0, 1, 0), scene);
    ambient.intensity = 1.0;
    ambient.diffuse = new BABYLON.Color3(1, 1, 1);
    ambient.groundColor = new BABYLON.Color3(0.42, 0.42, 0.42);
    const sun = new BABYLON.DirectionalLight("Sun", new BABYLON.Vector3(-0.4, -1, 0.35), scene);
    sun.intensity = 0.9;
    makeBaseplate();

    engine.runRenderLoop(() => {
      const now = performance.now();
      const delta = Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;
      if (mode === "client") movePlayer(delta);
      else moveCamera(delta);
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
        clientCameraPitch = Math.max(-0.15, Math.min(0.85, clientCameraPitch + dy * 0.004));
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
        null, "./", "roblox_r6_most_accurate_animations.glb", scene
      );
      importedMeshes = result.meshes;
      animationGroups = result.animationGroups || [];
      for (const mesh of importedMeshes) {
        mesh.isVisible = true;
        mesh.visibility = 1;
        mesh.hasVertexAlpha = false;
        mesh.useVertexColors = false;
        const material = mesh.material;
        if (material && material.getClassName && material.getClassName() === "PBRMaterial") {
          material.metallic = 0;
          material.roughness = 1;
          material.environmentIntensity = 0;
          material.directIntensity = 1;
          if (material.albedoTexture) {
            material.albedoTexture.level = 1;
            material.albedoTexture.gammaSpace = true;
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
      playerRoot.position.y = -minY;
      playerGroundY = playerRoot.position.y;
      verticalVelocity = 0;
      grounded = true;
      addPlayerTag(playerRoot, maxY - minY + 1);
      const idle = animationGroups.find(group => /idle|stand/i.test(group.name)) || animationGroups[0];
      if (idle) {
        idle.start(true);
        log("Animação ativa: " + (idle.name || "animação 1"));
      } else {
        log("Modelo carregado sem grupos de animação.", "error");
      }
      for (const group of animationGroups) {
        log("Animação encontrada: " + (group.name || "Sem nome"));
      }
      clientCameraYaw = 0;
      clientCameraPitch = 0.18;
      clientCameraDistance = 8;
      camera.detachControl();
      camera.position.set(0, playerRoot.position.y + 4.4, playerRoot.position.z - clientCameraDistance);
      camera.setTarget(playerRoot.position.add(new BABYLON.Vector3(0, 2.2, 0)));
      setMode("client");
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
    plane.position.y = height + 0.65;
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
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
    context.fillText("Player", 256, 74);
    texture.update();
    const material = new BABYLON.StandardMaterial("PlayerTagMaterial", scene);
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
    material.emissiveColor = new BABYLON.Color3(1, 1, 1);
    material.disableLighting = true;
    plane.material = material;
    plane.isPickable = false;
  }

  function stopClient() {
    if (mode !== "client") return;
    for (const group of animationGroups) group.stop();
    animationGroups = [];
    for (const mesh of importedMeshes) {
      if (mesh && !mesh.isDisposed()) mesh.dispose(false, true);
    }
    importedMeshes = [];
    if (playerRoot && !playerRoot.isDisposed()) playerRoot.dispose(false, true);
    playerRoot = null;
    camera.attachControl(canvas, true);
    camera.position.set(0, 13, -24);
    camera.setTarget(new BABYLON.Vector3(0, 2, 0));
    setMode("editor");
    status.textContent = "Baseplate | " + (engine.constructor.name.includes("WebGPU") ? "WebGPU" : "WebGL");
  }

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

  createScene().catch(error => {
    status.textContent = "Erro ao iniciar o motor";
    log("Falha ao iniciar Babylon.js: " + (error.message || error), "error");
    console.error(error);
  });
})();
