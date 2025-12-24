// 全局变量
let scene, camera, renderer, controls, composer;
let cubes = []; // 存储所有小方块
let isDragging = false;
let isRotating = false; // 正在进行层旋转动画
let isAutoPlaying = false; // 正在进行打乱或还原动画
let startMouse = { x: 0, y: 0 };
let intersectPoint = null;
let intersectFaceNormal = null;
let selectedCube = null;
let pivot; // 用于旋转的中心轴
let raycaster = new THREE.Raycaster();
let mouse = new THREE.Vector2();
let materialsMap = null; // 缓存材质
let actionHistory = []; // 操作历史栈 { axis, layerCoord, dir }

// 魔方参数
const CUBE_SIZE = 1.0;
const SPACING = 0.02; // 缝隙更小，为了流光效果
const TOTAL_SIZE = CUBE_SIZE + SPACING;
let dimension = 3; // 默认3阶

// 颜色定义 (更鲜艳的霓虹色)
const COLORS = {
    orange: 0xFF8800, 
    red:    0xFF0033, 
    white:  0xEEEEEE, 
    yellow: 0xFFDD00, 
    green:  0x00FF66, 
    blue:   0x0066FF, 
    internal: 0x111111 // 内部黑色
};

// UI 元素
const statusEl = document.getElementById('status-message');
const dimensionSlider = document.getElementById('dimension-slider');
const dimensionValue = document.getElementById('dimension-value');

// 悬停高亮材质
const highlightMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    opacity: 0.3,
    transparent: true,
    side: THREE.DoubleSide
});
let highlightMesh = null;

function createHighlightMesh() {
    const geometry = new THREE.BoxGeometry(TOTAL_SIZE, TOTAL_SIZE, TOTAL_SIZE);
    highlightMesh = new THREE.Mesh(geometry, highlightMaterial);
    highlightMesh.visible = false;
    scene.add(highlightMesh);
}

init();
animate();

function init() {
    // 1. 场景初始化
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050505); // 极深灰背景
    // 增加一点雾效，增强深邃感
    scene.fog = new THREE.FogExp2(0x050505, 0.02);

    // 2. 相机
    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
    updateCameraPosition();

    // 3. 渲染器
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.toneMapping = THREE.ReinhardToneMapping;
    document.body.appendChild(renderer.domElement);

    // 4. 后期处理 (Bloom)
    const renderScene = new THREE.RenderPass(scene, camera);
    const bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight), 
        1.5, 0.4, 0.85
    );
    bloomPass.threshold = 0.2;
    bloomPass.strength = 0.8; // 发光强度
    bloomPass.radius = 0.5;

    composer = new THREE.EffectComposer(renderer);
    composer.addPass(renderScene);
    composer.addPass(bloomPass);

    // 5. 灯光
    const ambientLight = new THREE.AmbientLight(0x404040);
    scene.add(ambientLight);

    // 增加多个彩色点光源，营造赛博朋克感
    const light1 = new THREE.PointLight(0x0088ff, 1, 100);
    light1.position.set(20, 20, 20);
    scene.add(light1);
    
    const light2 = new THREE.PointLight(0xff0055, 1, 100);
    light2.position.set(-20, -10, 10);
    scene.add(light2);

    const light3 = new THREE.PointLight(0x00ff88, 1, 100);
    light3.position.set(0, 20, -20);
    scene.add(light3);

    // 6. 控制器
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = false; 
    // 关键修复：配置鼠标按键，使右键也可以旋转视角
    controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE
    };

    // 7. 创建魔方
    createRubiksCube(dimension);
    createHighlightMesh(); // 显式初始化高亮网格

    // 8. 事件监听
    window.addEventListener('resize', onWindowResize);
    
    // 使用 pointerdown 并开启 capture 捕获模式，确保在 OrbitControls 之前拦截事件
    renderer.domElement.addEventListener('pointerdown', onMouseDown, { capture: true });
    renderer.domElement.addEventListener('pointermove', onMouseMove);
    window.addEventListener('pointerup', onMouseUp);
    
    document.getElementById('btn-scramble').addEventListener('click', scrambleCube);
    document.getElementById('btn-solve').addEventListener('click', solveCube);
    document.getElementById('btn-reset').addEventListener('click', () => {
        resetCube();
    });

    dimensionSlider.addEventListener('input', (e) => {
        dimension = parseInt(e.target.value);
        dimensionValue.textContent = dimension;
        resetCube();
    });

    pivot = new THREE.Group();
    scene.add(pivot);
    scene.remove(pivot);
}

function updateCameraPosition() {
    // 根据阶数调整相机距离
    const distance = Math.max(8, dimension * 2.5);
    camera.position.set(distance, distance * 0.8, distance);
    camera.lookAt(0, 0, 0);
}

function getFaceTexture(colorHex) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    
    // 背景黑色 (发光边框效果由材质emissive实现，这里画纯黑)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 128, 128);
    
    // 内部颜色块
    ctx.fillStyle = '#' + new THREE.Color(colorHex).getHexString();
    const padding = 10; 
    const r = 10; 
    const x = padding, y = padding, w = 128 - 2*padding, h = 128 - 2*padding;
    
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    
    // 添加一点高光纹理
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    const texture = new THREE.CanvasTexture(canvas);
    return new THREE.MeshStandardMaterial({ 
        map: texture,
        roughness: 0.2,
        metalness: 0.1,
        emissive: colorHex,
        emissiveIntensity: 0.2 // 自发光，配合 Bloom
    });
}

// 缓存材质
function initMaterials() {
    materialsMap = {
        right: getFaceTexture(COLORS.red),
        left: getFaceTexture(COLORS.orange),
        top: getFaceTexture(COLORS.white),
        bottom: getFaceTexture(COLORS.yellow),
        front: getFaceTexture(COLORS.green),
        back: getFaceTexture(COLORS.blue),
        black: new THREE.MeshStandardMaterial({ 
            color: 0x111111, 
            roughness: 0.6,
            emissive: 0x000000 
        })
    };
}

function createRubiksCube(dims) {
    if (!materialsMap) initMaterials();
    
    // 清理旧魔方
    cubes.forEach(cube => scene.remove(cube));
    cubes = [];
    actionHistory = []; // 清空历史
    
    statusEl.textContent = "";

    const offset = (dims - 1) / 2 * TOTAL_SIZE;

    // 优化：只创建表面方块
    for (let x = 0; x < dims; x++) {
        for (let y = 0; y < dims; y++) {
            for (let z = 0; z < dims; z++) {
                // 判断是否是内部方块
                const isInternal = (x > 0 && x < dims - 1) && 
                                   (y > 0 && y < dims - 1) && 
                                   (z > 0 && z < dims - 1);
                if (isInternal) continue;

                // 材质数组顺序: Right(x+), Left(x-), Top(y+), Bottom(y-), Front(z+), Back(z-)
                const mats = [
                    materialsMap.black, materialsMap.black,
                    materialsMap.black, materialsMap.black,
                    materialsMap.black, materialsMap.black
                ];

                // 只有暴露在表面的面才应用颜色材质
                if (x === dims - 1) mats[0] = materialsMap.right;
                if (x === 0) mats[1] = materialsMap.left;
                if (y === dims - 1) mats[2] = materialsMap.top;
                if (y === 0) mats[3] = materialsMap.bottom;
                if (z === dims - 1) mats[4] = materialsMap.front;
                if (z === 0) mats[5] = materialsMap.back;

                const geometry = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
                const mesh = new THREE.Mesh(geometry, mats);
                
                // 计算位置：中心对齐
                const wx = x * TOTAL_SIZE - offset;
                const wy = y * TOTAL_SIZE - offset;
                const wz = z * TOTAL_SIZE - offset;
                
                mesh.position.set(wx, wy, wz);
                
                // 记录逻辑坐标和初始目标状态以便还原检测
                mesh.userData = { 
                    isCube: true,
                    // 存储原始的逻辑坐标索引 (0 ~ N-1)
                    initialX: x, initialY: y, initialZ: z,
                    // 存储初始位置，用于简单还原检测
                    initialPos: new THREE.Vector3(wx, wy, wz)
                };
                
                cubes.push(mesh);
                scene.add(mesh);
            }
        }
    }
    
    updateCameraPosition();
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
}

// --- 交互核心逻辑 ---

// 悬停高亮材质
// const highlightMaterial = ... (Moved to top)
// let highlightMesh = null; (Moved to top)
// function createHighlightMesh() { ... } (Moved to top)

function onMouseDown(event) {
    if (isAutoPlaying) return; 
    if (isRotating) return;

    // 不再调用 preventDefault，因为 pointer events 可能需要默认行为
    // event.preventDefault(); 
    
    try {
        const rect = renderer.domElement.getBoundingClientRect();
        mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(mouse, camera);
        const intersects = raycaster.intersectObjects(cubes);

        if (intersects.length > 0) {
            // 核心：点击到魔方时，禁用视角控制器，并停止冒泡（虽然 enabled=false 应该足够）
            controls.enabled = false;
            event.stopPropagation(); // 尝试阻止事件传递给 OrbitControls
            
            isDragging = true;
            selectedCube = intersects[0].object;
            intersectPoint = intersects[0].point;
            
            intersectFaceNormal = intersects[0].face.normal.clone();
            intersectFaceNormal.applyQuaternion(selectedCube.quaternion).round();

            startMouse.x = event.clientX;
            startMouse.y = event.clientY;
            
            if (highlightMesh) highlightMesh.visible = false;
        } else {
            // 没点到魔方，确保控制器启用
            controls.enabled = true;
        }
    } catch (e) {
        console.error("MouseDown Error:", e);
        isDragging = false;
        controls.enabled = true;
    }
}

function onMouseMove(event) {
    // 处理悬停高亮
    if (!isDragging && !isRotating && !isAutoPlaying) {
        try {
            const rect = renderer.domElement.getBoundingClientRect();
            mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            
            raycaster.setFromCamera(mouse, camera);
            const intersects = raycaster.intersectObjects(cubes);
            
            if (intersects.length > 0) {
                if (!highlightMesh) createHighlightMesh();
                highlightMesh.position.copy(intersects[0].object.position);
                highlightMesh.rotation.copy(intersects[0].object.rotation);
                highlightMesh.visible = true;
                document.body.style.cursor = 'pointer';
            } else {
                if (highlightMesh) highlightMesh.visible = false;
                document.body.style.cursor = 'default';
            }
        } catch(e) {}
        return;
    }

    if (!isDragging || !selectedCube) return;

    try {
        const deltaX = event.clientX - startMouse.x;
        const deltaY = event.clientY - startMouse.y;

        if (Math.abs(deltaX) < 5 && Math.abs(deltaY) < 5) return;

        let moveDir = new THREE.Vector2(deltaX, deltaY).normalize();
        
        // 候选轴逻辑
        const possibleAxes = [];
        if (Math.abs(intersectFaceNormal.x) > 0.5) { 
            possibleAxes.push({ axis: 'y', screenDir: getScreenDirection(new THREE.Vector3(0, 1, 0)) });
            possibleAxes.push({ axis: 'z', screenDir: getScreenDirection(new THREE.Vector3(0, 0, 1)) });
        } else if (Math.abs(intersectFaceNormal.y) > 0.5) { 
            possibleAxes.push({ axis: 'x', screenDir: getScreenDirection(new THREE.Vector3(1, 0, 0)) });
            possibleAxes.push({ axis: 'z', screenDir: getScreenDirection(new THREE.Vector3(0, 0, 1)) });
        } else { 
            possibleAxes.push({ axis: 'x', screenDir: getScreenDirection(new THREE.Vector3(1, 0, 0)) });
            possibleAxes.push({ axis: 'y', screenDir: getScreenDirection(new THREE.Vector3(0, 1, 0)) });
        }

        let bestMatch = null;
        let maxDot = -1;

        possibleAxes.forEach(item => {
            const dot = Math.abs(moveDir.dot(item.screenDir));
            if (dot > maxDot) {
                maxDot = dot;
                bestMatch = item;
            }
        });

        if (bestMatch && maxDot > 0.3) { 
            const dragAxis = bestMatch.axis;
            let rotationAxis;
            let rotationDirection = moveDir.dot(bestMatch.screenDir) > 0 ? 1 : -1;
            
            let normalAxis;
            if (Math.abs(intersectFaceNormal.x) > 0.5) normalAxis = 'x';
            else if (Math.abs(intersectFaceNormal.y) > 0.5) normalAxis = 'y';
            else normalAxis = 'z';

            if (normalAxis === 'x') {
                if (dragAxis === 'y') rotationAxis = 'z';
                if (dragAxis === 'z') rotationAxis = 'y';
            } else if (normalAxis === 'y') {
                if (dragAxis === 'x') rotationAxis = 'z';
                if (dragAxis === 'z') rotationAxis = 'x';
            } else if (normalAxis === 'z') {
                if (dragAxis === 'x') rotationAxis = 'y';
                if (dragAxis === 'y') rotationAxis = 'x';
            }

            // 经验修正系数
            if (normalAxis === 'x' && dragAxis === 'z') rotationDirection *= -1;
            if (normalAxis === 'y' && dragAxis === 'z') rotationDirection *= -1;
            if (normalAxis === 'z' && dragAxis === 'y') rotationDirection *= -1;
            
            if (intersectFaceNormal[normalAxis] < 0) rotationDirection *= -1;
            
            rotateLayer(selectedCube, rotationAxis, rotationDirection);
            isDragging = false;
            selectedCube = null;
            if (highlightMesh) highlightMesh.visible = false;
        }
    } catch (e) {
        console.error("MouseMove Error:", e);
        isDragging = false;
        controls.enabled = true;
    }
}

function getScreenDirection(worldVector) {
    const v = worldVector.clone();
    const p1 = intersectPoint.clone();
    const p2 = intersectPoint.clone().add(worldVector.multiplyScalar(1));
    p1.project(camera);
    p2.project(camera);
    const dir = new THREE.Vector2(p2.x - p1.x, p2.y - p1.y).normalize();
    dir.y = -dir.y;
    return dir;
}

function onMouseUp() {
    isDragging = false;
    selectedCube = null;
    controls.enabled = true;
}

// 旋转层的逻辑
function rotateLayer(cubeObj, axis, direction) {
    if (isRotating) return;
    
    // 确定层索引
    // 使用新的坐标吸附逻辑计算层坐标
    const pos = cubeObj.position;
    let targetLayerCoord = 0;
    
    if (axis === 'x') targetLayerCoord = pos.x;
    if (axis === 'y') targetLayerCoord = pos.y;
    if (axis === 'z') targetLayerCoord = pos.z;

    // 找到所有近似的方块
    const EPSILON = TOTAL_SIZE * 0.1;
    let cubesToRotate = [];
    
    cubes.forEach(c => {
        if (axis === 'x' && Math.abs(c.position.x - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
        if (axis === 'y' && Math.abs(c.position.y - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
        if (axis === 'z' && Math.abs(c.position.z - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
    });

    performRotation(cubesToRotate, axis, direction, 300, () => {
        // 记录历史
        actionHistory.push({
            axis: axis,
            layerCoord: targetLayerCoord, // 记录层的物理坐标
            direction: direction
        });
        // 旋转结束后检查还原状态
        checkSolved();
    });
}

function performRotation(cubesToRotate, axis, dir, duration, callback) {
    if (cubesToRotate.length === 0) {
        if (callback) callback();
        return;
    }
    
    isRotating = true;

    scene.add(pivot);
    pivot.rotation.set(0, 0, 0);
    pivot.position.set(0, 0, 0);
    
    cubesToRotate.forEach(c => pivot.attach(c));
    
    const targetRotation = Math.PI / 2 * dir;
    
    // 播放旋转音效 (可选，暂不实现)
    
    new TWEEN.Tween(pivot.rotation)
        .to({ 
            x: axis === 'x' ? targetRotation : 0,
            y: axis === 'y' ? targetRotation : 0,
            z: axis === 'z' ? targetRotation : 0
        }, duration)
        .easing(TWEEN.Easing.Quadratic.Out)
        .onComplete(() => {
            pivot.updateMatrixWorld();
            const children = [...pivot.children];
            children.forEach(c => {
                scene.attach(c);
                // 对齐坐标到网格 (核心修正：支持偶数阶)
                // 算法：先反算回逻辑索引 (index)，再算回物理坐标
                // index = round( pos / TOTAL_SIZE + (dimension - 1) / 2 )
                // newPos = (index - (dimension - 1) / 2) * TOTAL_SIZE
                
                const halfDim = (dimension - 1) / 2;
                
                const snap = (val) => {
                    const index = Math.round(val / TOTAL_SIZE + halfDim);
                    return (index - halfDim) * TOTAL_SIZE;
                };

                c.position.x = snap(c.position.x);
                c.position.y = snap(c.position.y);
                c.position.z = snap(c.position.z);
                
                c.rotation.x = Math.round(c.rotation.x / (Math.PI/2)) * (Math.PI/2);
                c.rotation.y = Math.round(c.rotation.y / (Math.PI/2)) * (Math.PI/2);
                c.rotation.z = Math.round(c.rotation.z / (Math.PI/2)) * (Math.PI/2);
                
                c.updateMatrix();
            });
            scene.remove(pivot);
            isRotating = false;
            if (callback) callback();
        })
        .start();
}

function checkSolved() {
    if (isAutoPlaying) return;

    let solved = true;
    for (let c of cubes) {
        // 检查位置是否回到初始位置
        // 使用小阈值比较
        if (c.position.distanceTo(c.userData.initialPos) > 0.1) {
            solved = false;
            break;
        }
        
        // 还要检查旋转状态
        // 简单方法：所有轴的 rotation 必须是 PI/2 的偶数倍 (即 0, PI, 2PI...) 意味着面朝向正确?
        // 不一定，可能绕轴转了360度。
        // 用四元数比较更准确，或者直接比较 World Up Vector 等。
        // 但对于魔方，只要位置对了，且每个面的颜色朝向对了就行。
        // 如果位置对了，旋转只可能是 0 或者 错误。
        // 如果旋转是 90 度，颜色肯定对不上。
        // 所以，我们需要检查 c.quaternion 是否接近 Identity (或同构)。
        
        // 简化检查：检查 rotation 的 x,y,z 是否都是 PI/2 的 4 倍数 (即 2PI 整数倍)
        // 这个假设的前提是所有方块初始 rotation 都是 0。
        // 实际上 createRubiksCube 里我们没设 rotation。
        
        const eps = 0.01;
        const rx = Math.abs(c.rotation.x % (Math.PI * 2));
        const ry = Math.abs(c.rotation.y % (Math.PI * 2));
        const rz = Math.abs(c.rotation.z % (Math.PI * 2));
        
        const isZero = (val) => val < eps || Math.abs(val - Math.PI * 2) < eps;
        
        if (!isZero(rx) || !isZero(ry) || !isZero(rz)) {
            // 还有一种情况：魔方整体被旋转了，但这不影响“还原”。
            // 我们的 checkSolved 是基于绝对世界坐标的。
            // 实际上，只要“相对位置”还原即可。
            // 但因为我们没有整体旋转魔方（只是旋转 camera），所以世界坐标检查是有效的。
            // 不过 OrbitControls 只旋转 Camera。
            // 如果用户转了中间层，中心块位置没变，但其实魔方没还原。
            
            // 更严格的定义：每个小方块都回到了它初始的 (x,y,z) 并且 旋转归零。
            solved = false;
            break;
        }
    }

    if (solved) {
        statusEl.textContent = "🎉 恭喜还原！ 🎉";
        playWinEffect();
    } else {
        statusEl.textContent = "";
    }
}

function playWinEffect() {
    // 胜利特效：所有方块发光闪烁
    const originalEmissive = materialsMap.top.emissiveIntensity;
    
    // 简单的呼吸灯动画
    const obj = { val: 0.2 };
    new TWEEN.Tween(obj)
        .to({ val: 2.0 }, 500)
        .yoyo(true)
        .repeat(5)
        .onUpdate(() => {
            Object.values(materialsMap).forEach(m => {
                if(m.emissiveIntensity !== undefined) m.emissiveIntensity = obj.val;
            });
        })
        .onComplete(() => {
             Object.values(materialsMap).forEach(m => {
                if(m.emissiveIntensity !== undefined) m.emissiveIntensity = 0.2;
            });
        })
        .start();
}

function scrambleCube() {
    if (isAutoPlaying || isRotating) return;
    
    statusEl.textContent = "打乱中...";
    isAutoPlaying = true;
    const moves = dimension * 5; 
    const speed = 100; 
    
    let count = 0;
    
    function nextMove() {
        if (count >= moves) {
            isAutoPlaying = false;
            statusEl.textContent = "";
            checkSolved(); // 打乱完检查一下（虽然不太可能还原）
            return;
        }
        
        const randomCube = cubes[Math.floor(Math.random() * cubes.length)];
        const axes = ['x', 'y', 'z'];
        const axis = axes[Math.floor(Math.random() * axes.length)];
        const dir = Math.random() > 0.5 ? 1 : -1;
        
        // 找到该层所有方块
        const EPSILON = TOTAL_SIZE * 0.1;
        const pos = randomCube.position;
        // 确定层的物理坐标
        let targetLayerCoord = 0;
        if (axis === 'x') targetLayerCoord = pos.x;
        if (axis === 'y') targetLayerCoord = pos.y;
        if (axis === 'z') targetLayerCoord = pos.z;
        
        let cubesToRotate = [];
        cubes.forEach(c => {
            if (axis === 'x' && Math.abs(c.position.x - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
            if (axis === 'y' && Math.abs(c.position.y - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
            if (axis === 'z' && Math.abs(c.position.z - targetLayerCoord) < EPSILON) cubesToRotate.push(c);
        });
        
        performRotation(cubesToRotate, axis, dir, speed, () => {
             // 记录历史
             actionHistory.push({
                axis: axis,
                layerCoord: targetLayerCoord,
                direction: dir
            });
            count++;
            nextMove();
        });
    }
    
    nextMove();
}

function resetCube() {
    if (isRotating || isAutoPlaying) return;
    createRubiksCube(dimension);
}

// 自动还原功能
function solveCube() {
    if (isAutoPlaying || isRotating || actionHistory.length === 0) return;
    
    statusEl.textContent = "自动还原中...";
    isAutoPlaying = true;
    const speed = 150; // 还原速度稍慢一点以便观看
    
    function nextSolveStep() {
        if (actionHistory.length === 0) {
            isAutoPlaying = false;
            checkSolved();
            return;
        }
        
        // 取出最后一步操作
        const lastAction = actionHistory.pop();
        
        // 执行逆操作：方向取反
        const axis = lastAction.axis;
        const layerCoord = lastAction.layerCoord; // 使用物理坐标定位层
        const dir = -lastAction.direction; 
        
        // 找到该层方块
        const EPSILON = TOTAL_SIZE * 0.1;
        let cubesToRotate = [];
        cubes.forEach(c => {
            if (axis === 'x' && Math.abs(c.position.x - layerCoord) < EPSILON) cubesToRotate.push(c);
            if (axis === 'y' && Math.abs(c.position.y - layerCoord) < EPSILON) cubesToRotate.push(c);
            if (axis === 'z' && Math.abs(c.position.z - layerCoord) < EPSILON) cubesToRotate.push(c);
        });
        
        // 注意：这里不需要再 push 到 history 了，因为我们正在消耗 history
        // 但 performRotation 本身不负责 push history，那是 rotateLayer 和 scrambleCube 的事
        // 所以直接调用 performRotation 是安全的
        
        performRotation(cubesToRotate, axis, dir, speed, () => {
            nextSolveStep();
        });
    }
    
    nextSolveStep();
}

function animate(time) {
    requestAnimationFrame(animate);
    TWEEN.update(time);
    controls.update();
    // 使用 composer 替代 renderer.render
    composer.render();
}
