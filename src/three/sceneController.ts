import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type {
  CameraPreset,
  CuboidAnalysisResult,
  CuboidDimensions,
  CuboidPathId,
  CylinderDimensions,
  EdgeId,
  FaceId,
  HighlightColor,
  NetCell,
  PathOverlayId,
  SceneAction,
  ShapeType,
} from '@/contracts/api'

export interface SceneControllerCallbacks {
  onUnfoldProgressChange?: (progress: number) => void
  onCameraPresetChange?: (preset: CameraPreset) => void
  onUnfoldModeChange?: (mode: CuboidPathId | 'cylinder_lateral') => void
  onDimensionLabelsChange?: (visible: boolean) => void
}

export interface SceneSyncPayload {
  shape: ShapeType
  cuboidDimensions: CuboidDimensions
  cylinderDimensions: Required<CylinderDimensions>
  unfoldProgress: number
  activeUnfoldMode: CuboidPathId | 'cylinder_lateral'
  cuboidAnalysis: CuboidAnalysisResult | null
  netFoldMode: boolean
  netCells: NetCell[]
  showDimensionLabels: boolean
}

// ============================================================================
// Flat Pastel Design Palette Constants (Solid Matte Colors — Zero Gradients)
// ============================================================================

const SCENE_BG_COLOR = 0xfafafa
const EDGE_INK_COLOR = 0x181524
const OPTIMAL_PATH_COLOR = 0xbe185d // Deep Berry Crimson (high contrast on pastel faces)
const INK_PATH_COLOR = 0x181524 // Deep Ink Black

const PASTEL_PRIMARY = 0xa9c8ff // #A9C8FF: primary model face, selected net cells
const PASTEL_LAVENDER = 0xd6b8ff // #D6B8FF: active highlight / disconnected state
const PASTEL_CYAN = 0xc9f2ff // #C9F2FF: auxiliary unfolding faces
const PASTEL_PINK = 0xffb3de // #FFB3DE: warning / optimal accent

const HIGHLIGHT_FACE_HEX: Record<HighlightColor, number> = {
  primary: PASTEL_PRIMARY,
  warning: PASTEL_LAVENDER,
  success: PASTEL_CYAN,
  danger: PASTEL_PINK,
}

const HIGHLIGHT_PATH_HEX: Record<HighlightColor, number> = {
  primary: INK_PATH_COLOR,
  warning: 0x6d28d9,
  success: OPTIMAL_PATH_COLOR,
  danger: OPTIMAL_PATH_COLOR,
}

const FACE_BASE_COLORS: Record<FaceId, number> = {
  front: PASTEL_PRIMARY,
  back: PASTEL_CYAN,
  left: PASTEL_CYAN,
  right: PASTEL_CYAN,
  top: PASTEL_CYAN,
  bottom: PASTEL_CYAN,
  lateral: PASTEL_PRIMARY,
  top_cap: PASTEL_CYAN,
  bottom_cap: PASTEL_CYAN,
}

interface ActivePathSpec {
  pathId: PathOverlayId
  style: 'solid' | 'dashed'
  color: HighlightColor
}

interface TweenState {
  startVal: number
  endVal: number
  startTime: number
  durationMs: number
  resolve: () => void
}

interface CameraTweenState {
  startPos: THREE.Vector3
  endPos: THREE.Vector3
  startTarget: THREE.Vector3
  endTarget: THREE.Vector3
  startTime: number
  durationMs: number
  resolve: () => void
}

interface NetTreeNode {
  cell: NetCell
  key: string
  hingeGroup: THREE.Group
  foldAxis: 'x' | 'z' | null
  foldSign: number
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function disposeMaterial(mat: THREE.Material) {
  if ('map' in mat && mat.map instanceof THREE.Texture) {
    mat.map.dispose()
  }
  mat.dispose()
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          disposeMaterial(m)
        }
      } else {
        disposeMaterial(obj.material)
      }
    } else if (obj instanceof THREE.Sprite) {
      disposeMaterial(obj.material)
    }
  })
}

/**
 * Creates a crisp sharp-cornered (2px micro-bevel) flat solid-pastel tag sprite for 3D labels.
 */
function createPillCapsuleSprite(
  text: string,
  options?: { bgColor?: string; textColor?: string; borderColor?: string; scale?: number },
): THREE.Sprite {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const fontSize = 28
  const paddingX = 20
  const paddingY = 11

  if (ctx) {
    ctx.font = `700 ${fontSize}px "Noto Sans TC", "Segoe UI", sans-serif`
    const metrics = ctx.measureText(text)
    const width = Math.max(72, Math.ceil(metrics.width + paddingX * 2))
    const height = fontSize + paddingY * 2
    canvas.width = width
    canvas.height = height

    ctx.font = `700 ${fontSize}px "Noto Sans TC", "Segoe UI", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const border = 3
    const radius = 4

    ctx.fillStyle = options?.bgColor ?? '#FFFFFF'
    ctx.strokeStyle = options?.borderColor ?? '#181524'
    ctx.lineWidth = border

    ctx.beginPath()
    ctx.moveTo(border + radius, border)
    ctx.lineTo(width - border - radius, border)
    ctx.quadraticCurveTo(width - border, border, width - border, border + radius)
    ctx.lineTo(width - border, height - border - radius)
    ctx.quadraticCurveTo(width - border, height - border, width - border - radius, height - border)
    ctx.lineTo(border + radius, height - border)
    ctx.quadraticCurveTo(border, height - border, border, height - border - radius)
    ctx.lineTo(border, border + radius)
    ctx.quadraticCurveTo(border, border, border + radius, border)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = options?.textColor ?? '#181524'
    ctx.fillText(text, width / 2, height / 2 + 1)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  })
  const sprite = new THREE.Sprite(material)
  const scaleFactor = options?.scale ?? 0.0074
  sprite.scale.set(canvas.width * scaleFactor, canvas.height * scaleFactor, 1)
  sprite.renderOrder = 25
  return sprite
}

/**
 * Creates a matte solid-pastel plane with crisp deep-ink (#181524) wireframe border.
 */
function createMattePastelPlane(
  width: number,
  height: number,
  color: number,
  opacity = 0.96,
): { group: THREE.Group; mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const group = new THREE.Group()
  const geometry = new THREE.PlaneGeometry(width, height)
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  mesh.receiveShadow = false

  const edges = new THREE.EdgesGeometry(geometry)
  const lineMat = new THREE.LineBasicMaterial({ color: EDGE_INK_COLOR })
  const outline = new THREE.LineSegments(edges, lineMat)
  outline.renderOrder = 2

  group.add(mesh, outline)
  return { group, mesh, material }
}

/**
 * Creates a crisp 3D path rendered with TubeGeometry (both solid continuous tubes and dashed 3D tube segments)
 * for unmistakable contrast against matte pastel surfaces.
 */
function createPathTube(
  points: THREE.Vector3[],
  colorHex: number,
  style: 'solid' | 'dashed',
  radius = 0.068,
): THREE.Object3D {
  const group = new THREE.Group()
  if (points.length < 2) {
    return group
  }

  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.45,
    metalness: 0.0,
  })

  if (style === 'solid') {
    if (points.length >= 6) {
      // Smooth curved surface path (e.g. cylinder helix)
      const curve = new THREE.CatmullRomCurve3(points)
      const tubeGeo = new THREE.TubeGeometry(curve, 64, radius, 12, false)
      const tubeMesh = new THREE.Mesh(tubeGeo, mat)
      tubeMesh.renderOrder = 9
      group.add(tubeMesh)
      return group
    }

    // Piecewise-linear cuboid path: TubeGeometry per straight segment + crisp joint sphere at crease bend
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i]
      const p2 = points[i + 1]
      if (!p1 || !p2 || p1.distanceTo(p2) < 1e-4) continue
      const lineCurve = new THREE.LineCurve3(p1, p2)
      const tubeGeo = new THREE.TubeGeometry(lineCurve, 16, radius, 12, false)
      const segMesh = new THREE.Mesh(tubeGeo, mat)
      segMesh.renderOrder = 9
      group.add(segMesh)
    }

    for (let i = 1; i < points.length - 1; i++) {
      const pt = points[i]
      if (!pt) continue
      const joint = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 12, 12), mat)
      joint.position.copy(pt)
      joint.renderOrder = 9
      group.add(joint)
    }
    return group
  }

  // Dashed 3D TubeGeometry segments along the polyline
  const dashLen = 0.28
  const gapLen = 0.19
  const dashRadius = radius * 0.78

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]
    const p2 = points[i + 1]
    if (!p1 || !p2) continue
    const total = p1.distanceTo(p2)
    if (total < 1e-4) continue
    const dir = new THREE.Vector3().subVectors(p2, p1).normalize()

    let dist = 0
    while (dist < total) {
      const end = Math.min(total, dist + dashLen)
      if (end - dist > 0.04) {
        const a = p1.clone().addScaledVector(dir, dist)
        const b = p1.clone().addScaledVector(dir, end)
        const tubeGeo = new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 4, dashRadius, 8, false)
        const dashMesh = new THREE.Mesh(tubeGeo, mat)
        dashMesh.renderOrder = 8
        group.add(dashMesh)
      }
      dist += dashLen + gapLen
    }
  }

  return group
}

/**
 * Generates a subtle elliptical soft ambient shadow directly underneath the 3D model on #FAFAFA.
 */
function createSoftFloorContactShadow(): THREE.Mesh {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48,
    )
    grad.addColorStop(0, 'rgba(24, 21, 36, 0.11)')
    grad.addColorStop(0.55, 'rgba(24, 21, 36, 0.045)')
    grad.addColorStop(1, 'rgba(24, 21, 36, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }

  const texture = new THREE.CanvasTexture(canvas)
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  })
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
  plane.rotation.x = -Math.PI / 2
  plane.position.y = -0.028
  plane.renderOrder = -1
  return plane
}

export class UnfoldSceneController {
  private readonly container: HTMLElement
  private readonly callbacks: SceneControllerCallbacks

  // Core Three.js instances (strictly plain class fields, NEVER Vue reactive!)
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly renderer: THREE.WebGLRenderer
  private readonly controls: OrbitControls
  private readonly resizeObserver: ResizeObserver

  // Scene hierarchy groups
  private readonly worldGroup: THREE.Group
  private readonly dynamicGroup: THREE.Group
  private readonly overlayGroup: THREE.Group
  private readonly labelGroup: THREE.Group
  private readonly edgeHighlightGroup: THREE.Group
  private readonly softShadowDisc: THREE.Mesh

  // Right sidebar visual framing offset (keeps model centered in visible canvas)
  private rightInsetPx = 0

  // Current logical state
  private shape: ShapeType = 'cuboid'
  private cuboidDims: CuboidDimensions = { length: 4, width: 3, height: 2 }
  private cylinderDims: Required<CylinderDimensions> = { radius: 3, height: 8, arcFraction: 0.5 }
  private unfoldProgress = 0
  private activeUnfoldMode: CuboidPathId | 'cylinder_lateral' = 'front_top'
  private cuboidAnalysis: CuboidAnalysisResult | null = null
  private netFoldMode = false
  private netCells: NetCell[] = []
  private showDimensionLabels = true

  // Visual highlights driven by SceneActions
  private highlightedFaces = new Map<FaceId, HighlightColor>()
  private highlightedEdge: { edge: EdgeId; label?: string } | null = null
  private activePaths: ActivePathSpec[] = [
    { pathId: 'front_top', style: 'solid', color: 'success' },
  ]
  private highlightedNetCells: {
    cells: NetCell[]
    status: 'valid' | 'overlap' | 'disconnected'
  } | null = null

  // Active face material lookup for highlights
  private faceMaterials = new Map<FaceId, THREE.MeshStandardMaterial>()

  // Dynamic rig update hooks
  private cuboidHinges: {
    rightPivot?: THREE.Group
    backPivot?: THREE.Group
    leftPivot?: THREE.Group
    topPivot?: THREE.Group
    bottomPivot?: THREE.Group
    topAttachedToLeft?: boolean
  } = {}

  private netTreeNodes: NetTreeNode[] = []

  // Cylinder dynamic mesh refs for smooth isometric unrolling
  private cylLateralMesh: THREE.Mesh | null = null
  private cylLateralEdges: THREE.LineSegments | null = null
  private cylTopCapPivot: THREE.Group | null = null
  private cylBottomCapPivot: THREE.Group | null = null

  // Animation loop & tweens
  private rafId: number | null = null
  private unfoldTween: TweenState | null = null
  private cameraTween: CameraTweenState | null = null
  private actionQueueRunId = 0
  private lastCameraPreset: CameraPreset = 'isometric'
  private disposed = false

  constructor(container: HTMLElement, callbacks: SceneControllerCallbacks = {}) {
    this.container = container
    this.callbacks = callbacks

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(SCENE_BG_COLOR)

    const width = Math.max(container.clientWidth, 320)
    const height = Math.max(container.clientHeight, 240)

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 200)
    this.camera.position.set(8.8, 6.8, 10.2)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(width, height)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.container.appendChild(this.renderer.domElement)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxDistance = 60
    this.controls.minDistance = 2.8
    this.controls.target.set(0, 1.4, 0)

    // Clean, even matte pastel studio lighting + soft directional shadow
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xfafafa, 1.05)
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.52)
    keyLight.position.set(8, 18, 10)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(2048, 2048)
    keyLight.shadow.radius = 6
    keyLight.shadow.bias = -0.0005
    keyLight.shadow.camera.near = 2
    keyLight.shadow.camera.far = 45
    keyLight.shadow.camera.left = -16
    keyLight.shadow.camera.right = 16
    keyLight.shadow.camera.top = 16
    keyLight.shadow.camera.bottom = -16

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.25)
    fillLight.position.set(-10, 8, -8)
    this.scene.add(hemiLight, keyLight, fillLight)

    // Invisible shadow catcher + subtle soft contact shadow right beneath model (NO GridHelper)
    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.ShadowMaterial({ color: EDGE_INK_COLOR, opacity: 0.08 }),
    )
    shadowCatcher.rotation.x = -Math.PI / 2
    shadowCatcher.position.y = -0.032
    shadowCatcher.receiveShadow = true
    this.scene.add(shadowCatcher)

    this.softShadowDisc = createSoftFloorContactShadow()
    this.scene.add(this.softShadowDisc)

    this.worldGroup = new THREE.Group()
    this.dynamicGroup = new THREE.Group()
    this.overlayGroup = new THREE.Group()
    this.labelGroup = new THREE.Group()
    this.edgeHighlightGroup = new THREE.Group()

    this.worldGroup.add(
      this.dynamicGroup,
      this.overlayGroup,
      this.edgeHighlightGroup,
      this.labelGroup,
    )
    this.scene.add(this.worldGroup)

    this.resizeObserver = new ResizeObserver(() => this.handleResize())
    this.resizeObserver.observe(this.container)

    this.rebuildGeometry()
    this.focusCamera('isometric', 0)
    this.startLoop()
  }

  public setViewportRightInset(insetPx: number) {
    this.rightInsetPx = Math.max(0, insetPx)
    this.applyCameraViewportOffset()
  }

  private applyCameraViewportOffset() {
    if (this.disposed) return
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    if (width >= 960 && this.rightInsetPx > 0) {
      // Shift view window right so the 3D subject stays centered in the open canvas left of the floating sidebar
      this.camera.setViewOffset(width, height, Math.round(this.rightInsetPx * 0.45), 0, width, height)
    } else {
      this.camera.clearViewOffset()
    }
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private handleResize() {
    if (this.disposed) return
    const prevAspect = this.camera.aspect
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    this.renderer.setSize(width, height)
    this.applyCameraViewportOffset()
    if (!this.cameraTween && Math.abs(prevAspect - this.camera.aspect) > 0.15) {
      void this.focusCamera(this.lastCameraPreset, 0)
    }
  }

  private updateSoftShadowFootprint() {
    if (this.shape === 'cuboid' && this.netFoldMode) {
      this.softShadowDisc.scale.set(10, 10, 1)
      this.softShadowDisc.position.set(0, -0.028, 0)
      return
    }
    if (this.shape === 'cuboid') {
      const { length: L, width: W } = this.cuboidDims
      const sx = Math.max(4, (L + W * this.unfoldProgress) * 1.9)
      const sz = Math.max(4, W * 2.1)
      this.softShadowDisc.scale.set(sx, sz, 1)
      this.softShadowDisc.position.set(this.unfoldProgress * W * 0.25, -0.028, 0)
      return
    }
    const { radius: r } = this.cylinderDims
    const w = 2 * r + (2 * Math.PI * r - 2 * r) * this.unfoldProgress
    this.softShadowDisc.scale.set(Math.max(5, w * 1.55), Math.max(5, r * 3.6), 1)
    this.softShadowDisc.position.set(0, -0.028, r * this.unfoldProgress * 0.35)
  }

  private startLoop() {
    const tick = (now: number) => {
      if (this.disposed) return
      this.rafId = window.requestAnimationFrame(tick)

      // Update unfold progress tween
      if (this.unfoldTween) {
        const { startVal, endVal, startTime, durationMs, resolve } = this.unfoldTween
        const elapsed = now - startTime
        const t = durationMs <= 0 ? 1 : Math.min(1, elapsed / durationMs)
        const eased = easeInOutCubic(t)
        const nextProgress = startVal + (endVal - startVal) * eased
        this.applyUnfoldProgressInternal(nextProgress)
        this.callbacks.onUnfoldProgressChange?.(nextProgress)
        if (t >= 1) {
          this.unfoldTween = null
          resolve()
        }
      }

      // Update smooth camera preset tween
      if (this.cameraTween) {
        const { startPos, endPos, startTarget, endTarget, startTime, durationMs, resolve } =
          this.cameraTween
        const elapsed = now - startTime
        const t = durationMs <= 0 ? 1 : Math.min(1, elapsed / durationMs)
        const eased = easeInOutCubic(t)
        this.camera.position.lerpVectors(startPos, endPos, eased)
        this.controls.target.lerpVectors(startTarget, endTarget, eased)
        if (t >= 1) {
          this.cameraTween = null
          resolve()
        }
      }

      this.controls.update()
      this.renderer.render(this.scene, this.camera)
    }

    this.rafId = window.requestAnimationFrame(tick)
  }

  // ============================================================================
  // Public State Sync API (called from Scene3D.vue)
  // ============================================================================

  public syncState(payload: SceneSyncPayload) {
    const shapeChanged = this.shape !== payload.shape
    const cuboidChanged =
      this.cuboidDims.length !== payload.cuboidDimensions.length ||
      this.cuboidDims.width !== payload.cuboidDimensions.width ||
      this.cuboidDims.height !== payload.cuboidDimensions.height
    const cylChanged =
      this.cylinderDims.radius !== payload.cylinderDimensions.radius ||
      this.cylinderDims.height !== payload.cylinderDimensions.height ||
      this.cylinderDims.arcFraction !== payload.cylinderDimensions.arcFraction
    const modeChanged = this.activeUnfoldMode !== payload.activeUnfoldMode
    const netModeChanged = this.netFoldMode !== payload.netFoldMode
    const netCellsChanged =
      this.netCells.length !== payload.netCells.length ||
      this.netCells.some(
        (c, i) => c.row !== payload.netCells[i]?.row || c.col !== payload.netCells[i]?.col,
      )

    this.shape = payload.shape
    this.cuboidDims = { ...payload.cuboidDimensions }
    this.cylinderDims = { ...payload.cylinderDimensions }
    this.activeUnfoldMode = payload.activeUnfoldMode
    this.cuboidAnalysis = payload.cuboidAnalysis
    this.netFoldMode = payload.netFoldMode
    this.netCells = payload.netCells.map((c) => ({ ...c }))
    this.showDimensionLabels = payload.showDimensionLabels

    if (shapeChanged) {
      this.highlightedFaces.clear()
      this.highlightedEdge = null
      this.highlightedNetCells = null
      if (this.shape === 'cuboid') {
        const mode: CuboidPathId =
          this.activeUnfoldMode === 'cylinder_lateral' ? 'front_top' : this.activeUnfoldMode
        this.activePaths = [{ pathId: mode, style: 'solid', color: 'primary' }]
      } else {
        this.activePaths = [
          {
            pathId: this.cylinderDims.arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full',
            style: 'solid',
            color: 'success',
          },
        ]
      }
    } else if (this.shape === 'cylinder' && cylChanged) {
      const targetId: PathOverlayId =
        this.cylinderDims.arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full'
      if (
        this.activePaths.length === 1 &&
        (this.activePaths[0]?.pathId === 'cylinder_half' ||
          this.activePaths[0]?.pathId === 'cylinder_full')
      ) {
        this.activePaths = [{ pathId: targetId, style: 'solid', color: 'success' }]
      }
    }

    if (shapeChanged || cuboidChanged || cylChanged || modeChanged || netModeChanged || netCellsChanged) {
      this.rebuildGeometry()
    } else {
      this.refreshFaceHighlightColors()
      this.rebuildOverlaysAndLabels()
    }

    if (Math.abs(this.unfoldProgress - payload.unfoldProgress) > 0.002 && !this.unfoldTween) {
      this.applyUnfoldProgressInternal(payload.unfoldProgress)
    }

    if (shapeChanged || netModeChanged) {
      this.focusCamera(this.netFoldMode ? 'top' : 'isometric', 450)
    }
  }

  public setUnfoldProgressImmediate(progress: number) {
    if (this.unfoldTween) {
      this.unfoldTween.resolve()
      this.unfoldTween = null
    }
    this.applyUnfoldProgressInternal(Math.max(0, Math.min(1, progress)))
  }

  // ============================================================================
  // 10 SceneAction Sequential Executor
  // ============================================================================

  public async executeSceneActions(actions: SceneAction[]): Promise<void> {
    if (actions.length === 0 || this.disposed) return
    const runId = ++this.actionQueueRunId

    for (const action of actions) {
      if (this.disposed || runId !== this.actionQueueRunId) return
      await this.executeSingleAction(action)
    }
  }

  private async executeSingleAction(action: SceneAction): Promise<void> {
    switch (action.type) {
      case 'set_unfold': {
        const target = Math.max(0, Math.min(1, action.progress))
        const durationMs = action.durationMs ?? 700
        await this.animateUnfoldTo(target, durationMs)
        break
      }
      case 'select_unfold_mode': {
        this.activeUnfoldMode = action.pathId
        this.callbacks.onUnfoldModeChange?.(action.pathId)
        if (action.pathId !== 'cylinder_lateral' && this.shape === 'cuboid') {
          this.netFoldMode = false
          if (this.activePaths.length <= 1) {
            this.activePaths = [{ pathId: action.pathId, style: 'solid', color: 'primary' }]
          }
        }
        this.rebuildGeometry()
        break
      }
      case 'highlight_faces': {
        this.highlightedFaces.clear()
        const color: HighlightColor = action.color ?? 'warning'
        for (const face of action.faces) {
          this.highlightedFaces.set(face, color)
        }
        this.refreshFaceHighlightColors()
        break
      }
      case 'highlight_edge': {
        this.highlightedEdge = { edge: action.edge, label: action.label }
        this.rebuildEdgeHighlight()
        break
      }
      case 'show_path': {
        const style = action.style ?? 'solid'
        const color = action.color ?? 'primary'
        if (action.pathId === 'interior_chord' || action.pathId === 'manhattan_edges') {
          const withoutDup = this.activePaths.filter((p) => p.pathId !== action.pathId)
          this.activePaths = [...withoutDup, { pathId: action.pathId, style, color }]
        } else {
          this.activePaths = [{ pathId: action.pathId, style, color }]
        }
        this.rebuildOverlaysAndLabels()
        break
      }
      case 'compare_paths': {
        const optimalIds = this.cuboidAnalysis?.optimalPathIds ?? []
        this.activePaths = action.pathIds.map((pathId) => {
          const isOptimal =
            (pathId === 'front_right' || pathId === 'front_top' || pathId === 'right_top') &&
            optimalIds.includes(pathId)
          return {
            pathId,
            style: isOptimal ? 'solid' : 'dashed',
            color: isOptimal ? 'success' : 'primary',
          }
        })
        this.rebuildOverlaysAndLabels()
        break
      }
      case 'highlight_net_cells': {
        this.highlightedNetCells = {
          cells: action.cells.map((c) => ({ ...c })),
          status: action.status,
        }
        if (this.shape === 'cuboid') {
          this.netFoldMode = true
          if (action.cells.length > 0 && this.netCells.length === 0) {
            this.netCells = action.cells.map((c) => ({ ...c }))
          }
          this.rebuildGeometry()
        }
        break
      }
      case 'focus_camera': {
        await this.focusCamera(action.preset, 520)
        this.callbacks.onCameraPresetChange?.(action.preset)
        break
      }
      case 'toggle_dimension_labels': {
        this.showDimensionLabels = action.visible
        this.labelGroup.visible = action.visible
        this.callbacks.onDimensionLabelsChange?.(action.visible)
        break
      }
      case 'reset_view': {
        this.highlightedFaces.clear()
        this.highlightedEdge = null
        this.highlightedNetCells = null
        if (this.shape === 'cuboid') {
          const mode: CuboidPathId =
            this.activeUnfoldMode === 'cylinder_lateral' ? 'front_top' : this.activeUnfoldMode
          this.activePaths = [{ pathId: mode, style: 'solid', color: 'primary' }]
        } else {
          this.activePaths = [
            {
              pathId: this.cylinderDims.arcFraction === 0.5 ? 'cylinder_half' : 'cylinder_full',
              style: 'solid',
              color: 'success',
            },
          ]
        }
        this.refreshFaceHighlightColors()
        this.rebuildEdgeHighlight()
        this.rebuildOverlaysAndLabels()
        await this.focusCamera('isometric', 450)
        this.callbacks.onCameraPresetChange?.('isometric')
        break
      }
    }
  }

  private animateUnfoldTo(target: number, durationMs: number): Promise<void> {
    if (this.unfoldTween) {
      this.unfoldTween.resolve()
      this.unfoldTween = null
    }
    if (durationMs <= 16) {
      this.applyUnfoldProgressInternal(target)
      this.callbacks.onUnfoldProgressChange?.(target)
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      this.unfoldTween = {
        startVal: this.unfoldProgress,
        endVal: target,
        startTime: performance.now(),
        durationMs,
        resolve,
      }
    })
  }

  public focusCamera(preset: CameraPreset, durationMs = 480): Promise<void> {
    this.lastCameraPreset = preset
    const { target, distance } = this.computeFraming()
    const endPos = new THREE.Vector3()

    switch (preset) {
      case 'isometric':
        endPos.set(target.x + distance * 0.78, target.y + distance * 0.62, target.z + distance * 0.9)
        break
      case 'front':
        endPos.set(target.x, target.y, target.z + distance * 1.28)
        break
      case 'top':
        endPos.set(target.x, target.y + distance * 1.38, target.z + 0.05)
        break
      case 'side':
        endPos.set(target.x + distance * 1.28, target.y + distance * 0.16, target.z)
        break
      case 'net_2d':
        if (this.netFoldMode) {
          endPos.set(target.x, target.y + distance * 1.4, target.z + 0.04)
        } else {
          endPos.set(target.x, target.y, target.z + distance * 1.52)
        }
        break
    }

    if (this.cameraTween) {
      this.cameraTween.resolve()
      this.cameraTween = null
    }

    if (durationMs <= 16) {
      this.camera.position.copy(endPos)
      this.controls.target.copy(target)
      this.controls.update()
      return Promise.resolve()
    }

    return new Promise<void>((resolve) => {
      this.cameraTween = {
        startPos: this.camera.position.clone(),
        endPos,
        startTarget: this.controls.target.clone(),
        endTarget: target,
        startTime: performance.now(),
        durationMs,
        resolve,
      }
    })
  }

  private computeFraming(): { target: THREE.Vector3; distance: number } {
    const aspect = Math.max(0.35, this.camera.aspect || 1)
    const portraitBoost = aspect < 1 ? Math.min(1.85, (1 / Math.sqrt(aspect)) * 1.15) : 1

    if (this.shape === 'cuboid' && this.netFoldMode) {
      return {
        target: new THREE.Vector3(0, 0.7, 0),
        distance: 12.2 * portraitBoost,
      }
    }

    if (this.shape === 'cuboid') {
      const { length: L, width: W, height: H } = this.cuboidDims
      const unfoldFactor = this.unfoldProgress
      const span = Math.max(L + W * (1 + unfoldFactor * 0.9), H + W * (1 + unfoldFactor * 0.8), 4)
      const centerX = unfoldFactor * (W * 0.35)
      const centerY = H / 2 + unfoldFactor * (W * 0.1)
      return {
        target: new THREE.Vector3(centerX, centerY, 0),
        distance: Math.max(8.2, span * 1.65) * portraitBoost,
      }
    }

    const { radius: r, height: h } = this.cylinderDims
    const unfoldedWidth = 2 * Math.PI * r
    const span = Math.max(h, 2 * r + (unfoldedWidth - 2 * r) * this.unfoldProgress, 5)
    return {
      target: new THREE.Vector3(0, h / 2, r * this.unfoldProgress * 0.5),
      distance: Math.max(9.8, span * 1.48) * portraitBoost,
    }
  }

  // ============================================================================
  // Geometry Builders
  // ============================================================================

  private clearGroup(group: THREE.Group) {
    while (group.children.length > 0) {
      const child = group.children[0]
      if (!child) break
      group.remove(child)
      disposeObject3D(child)
    }
  }

  private rebuildGeometry() {
    this.clearGroup(this.dynamicGroup)
    this.faceMaterials.clear()
    this.cuboidHinges = {}
    this.netTreeNodes = []
    this.cylLateralMesh = null
    this.cylLateralEdges = null
    this.cylTopCapPivot = null
    this.cylBottomCapPivot = null

    if (this.shape === 'cuboid') {
      if (this.netFoldMode) {
        this.build5x5NetFoldRig()
      } else {
        this.buildCuboidHingeRig()
      }
    } else {
      this.buildCylinderUnrollRig()
    }

    this.applyUnfoldProgressInternal(this.unfoldProgress)
    this.refreshFaceHighlightColors()
    this.rebuildEdgeHighlight()
    this.rebuildOverlaysAndLabels()
  }

  private buildCuboidHingeRig() {
    const { length: L, width: W, height: H } = this.cuboidDims
    const root = new THREE.Group()
    root.position.set(-L / 2, 0, -W / 2)
    this.dynamicGroup.add(root)

    // 1. Front face (Primary Pastel #A9C8FF)
    const front = createMattePastelPlane(L, H, FACE_BASE_COLORS.front)
    front.group.position.set(L / 2, H / 2, W)
    this.faceMaterials.set('front', front.material)
    root.add(front.group)

    // 2. Right face (Auxiliary Pastel #C9F2FF)
    const rightPivot = new THREE.Group()
    rightPivot.position.set(L, 0, W)
    const right = createMattePastelPlane(W, H, FACE_BASE_COLORS.right)
    right.group.rotation.y = Math.PI / 2
    right.group.position.set(0, H / 2, -W / 2)
    this.faceMaterials.set('right', right.material)
    rightPivot.add(right.group)
    root.add(rightPivot)

    // 3. Back face
    const backPivot = new THREE.Group()
    backPivot.position.set(0, 0, -W)
    const back = createMattePastelPlane(L, H, FACE_BASE_COLORS.back)
    back.group.rotation.y = Math.PI
    back.group.position.set(-L / 2, H / 2, 0)
    this.faceMaterials.set('back', back.material)
    backPivot.add(back.group)
    rightPivot.add(backPivot)

    // 4. Left face
    const leftPivot = new THREE.Group()
    leftPivot.position.set(0, 0, W)
    const left = createMattePastelPlane(W, H, FACE_BASE_COLORS.left)
    left.group.rotation.y = -Math.PI / 2
    left.group.position.set(0, H / 2, -W / 2)
    this.faceMaterials.set('left', left.material)
    leftPivot.add(left.group)
    root.add(leftPivot)

    // 5. Bottom face
    const bottomPivot = new THREE.Group()
    bottomPivot.position.set(0, 0, W)
    const bottom = createMattePastelPlane(L, W, FACE_BASE_COLORS.bottom)
    bottom.group.rotation.x = Math.PI / 2
    bottom.group.position.set(L / 2, 0, -W / 2)
    this.faceMaterials.set('bottom', bottom.material)
    bottomPivot.add(bottom.group)
    root.add(bottomPivot)

    // 6. Top face
    const topAttachedToLeft = this.activeUnfoldMode === 'right_top'
    const topPivot = new THREE.Group()
    const top = createMattePastelPlane(L, W, FACE_BASE_COLORS.top)
    top.group.rotation.x = -Math.PI / 2
    top.group.position.set(L / 2, 0, -W / 2)
    this.faceMaterials.set('top', top.material)
    topPivot.add(top.group)

    if (topAttachedToLeft) {
      topPivot.position.set(0, H, 0)
      leftPivot.add(topPivot)
    } else {
      topPivot.position.set(0, H, W)
      root.add(topPivot)
    }

    this.cuboidHinges = {
      rightPivot,
      backPivot,
      leftPivot,
      topPivot,
      bottomPivot,
      topAttachedToLeft,
    }
  }

  private build5x5NetFoldRig() {
    const cellSize = 1.65
    const root = new THREE.Group()
    this.dynamicGroup.add(root)

    if (this.netCells.length === 0) {
      const hintSprite = createPillCapsuleSprite('請在右側 5×5 網格點選方格', {
        bgColor: '#C9F2FF',
        borderColor: '#181524',
        textColor: '#181524',
        scale: 0.0085,
      })
      hintSprite.position.set(0, 1.2, 0)
      root.add(hintSprite)
      return
    }

    const avgRow = this.netCells.reduce((s, c) => s + c.row, 0) / this.netCells.length
    const avgCol = this.netCells.reduce((s, c) => s + c.col, 0) / this.netCells.length

    const overlapSet = new Set<string>()
    const backendOverlaps = this.cuboidAnalysis?.netValidation?.overlappingCells ?? []
    for (const oc of backendOverlaps) {
      overlapSet.add(`${oc.row},${oc.col}`)
    }
    if (this.highlightedNetCells?.status === 'overlap') {
      for (const hc of this.highlightedNetCells.cells) {
        overlapSet.add(`${hc.row},${hc.col}`)
      }
    }

    const isValid = this.cuboidAnalysis?.netValidation?.isValid ?? false
    const isDisconnected = this.cuboidAnalysis?.netValidation?.reason === 'DISCONNECTED_NET'

    const cellMap = new Map<string, NetCell>()
    for (const c of this.netCells) {
      cellMap.set(`${c.row},${c.col}`, c)
    }

    const visited = new Set<string>()

    const makeTileMaterial = (cell: NetCell): THREE.MeshStandardMaterial => {
      const key = `${cell.row},${cell.col}`
      const isOverlap = overlapSet.has(key)
      let color = PASTEL_PRIMARY // #A9C8FF default selected net cell
      if (isOverlap) {
        color = PASTEL_PINK // #FFB3DE vivid overlap highlight paired with #BE185D edges
      } else if (isValid) {
        color = PASTEL_CYAN // #C9F2FF valid folding net
      } else if (isDisconnected) {
        color = PASTEL_LAVENDER // #D6B8FF disconnected warning
      }

      return new THREE.MeshStandardMaterial({
        color,
        roughness: 0.9,
        metalness: 0.0,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
      })
    }

    const addTileVisual = (parent: THREE.Group, cell: NetCell, offsetX: number, offsetZ: number) => {
      const geom = new THREE.PlaneGeometry(cellSize * 0.98, cellSize * 0.98)
      const mat = makeTileMaterial(cell)
      const mesh = new THREE.Mesh(geom, mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(offsetX, 0.01, offsetZ)
      mesh.castShadow = true

      const edges = new THREE.EdgesGeometry(geom)
      const isOverlap = overlapSet.has(`${cell.row},${cell.col}`)
      const lineMat = new THREE.LineBasicMaterial({
        color: isOverlap ? OPTIMAL_PATH_COLOR : EDGE_INK_COLOR,
      })
      const outline = new THREE.LineSegments(edges, lineMat)
      outline.rotation.x = -Math.PI / 2
      outline.position.set(offsetX, 0.015, offsetZ)

      parent.add(mesh, outline)
      return { mesh, material: mat }
    }

    for (const startCell of this.netCells) {
      const startKey = `${startCell.row},${startCell.col}`
      if (visited.has(startKey)) continue
      visited.add(startKey)

      const compRoot = new THREE.Group()
      compRoot.position.set(
        (startCell.col - avgCol) * cellSize,
        0.02,
        (startCell.row - avgRow) * cellSize,
      )
      root.add(compRoot)

      const rootTile = addTileVisual(compRoot, startCell, 0, 0)
      this.netTreeNodes.push({
        cell: startCell,
        key: startKey,
        hingeGroup: compRoot,
        foldAxis: null,
        foldSign: 0,
        mesh: rootTile.mesh,
        material: rootTile.material,
      })

      const queue: Array<{ cell: NetCell; localCenterGroup: THREE.Group }> = [
        { cell: startCell, localCenterGroup: compRoot },
      ]

      while (queue.length > 0) {
        const curr = queue.shift()
        if (!curr) break

        const dirs: Array<{
          dr: number
          dc: number
          hingeX: number
          hingeZ: number
          tileOffsetX: number
          tileOffsetZ: number
          foldAxis: 'x' | 'z'
          foldSign: number
        }> = [
          {
            dr: 0,
            dc: 1,
            hingeX: cellSize / 2,
            hingeZ: 0,
            tileOffsetX: cellSize / 2,
            tileOffsetZ: 0,
            foldAxis: 'z',
            foldSign: 1,
          },
          {
            dr: 0,
            dc: -1,
            hingeX: -cellSize / 2,
            hingeZ: 0,
            tileOffsetX: -cellSize / 2,
            tileOffsetZ: 0,
            foldAxis: 'z',
            foldSign: -1,
          },
          {
            dr: 1,
            dc: 0,
            hingeX: 0,
            hingeZ: cellSize / 2,
            tileOffsetX: 0,
            tileOffsetZ: cellSize / 2,
            foldAxis: 'x',
            foldSign: -1,
          },
          {
            dr: -1,
            dc: 0,
            hingeX: 0,
            hingeZ: -cellSize / 2,
            tileOffsetX: 0,
            tileOffsetZ: -cellSize / 2,
            foldAxis: 'x',
            foldSign: 1,
          },
        ]

        for (const d of dirs) {
          const nr = curr.cell.row + d.dr
          const nc = curr.cell.col + d.dc
          const nKey = `${nr},${nc}`
          const nextCell = cellMap.get(nKey)
          if (!nextCell || visited.has(nKey)) continue
          visited.add(nKey)

          const hinge = new THREE.Group()
          hinge.position.set(d.hingeX, 0, d.hingeZ)
          curr.localCenterGroup.add(hinge)

          const tile = addTileVisual(hinge, nextCell, d.tileOffsetX, d.tileOffsetZ)

          const childCenter = new THREE.Group()
          childCenter.position.set(d.tileOffsetX, 0, d.tileOffsetZ)
          hinge.add(childCenter)

          this.netTreeNodes.push({
            cell: nextCell,
            key: nKey,
            hingeGroup: hinge,
            foldAxis: d.foldAxis,
            foldSign: d.foldSign,
            mesh: tile.mesh,
            material: tile.material,
          })

          queue.push({ cell: nextCell, localCenterGroup: childCenter })
        }
      }
    }
  }

  private buildCylinderUnrollRig() {
    const { radius: r, height: h } = this.cylinderDims
    const root = new THREE.Group()
    this.dynamicGroup.add(root)

    const segU = 64
    const segV = 2
    const lateralGeo = new THREE.PlaneGeometry(2 * Math.PI * r, h, segU, segV)
    const lateralMat = new THREE.MeshStandardMaterial({
      color: FACE_BASE_COLORS.lateral,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
    this.faceMaterials.set('lateral', lateralMat)

    const lateralMesh = new THREE.Mesh(lateralGeo, lateralMat)
    lateralMesh.castShadow = true
    root.add(lateralMesh)
    this.cylLateralMesh = lateralMesh

    const borderGeo = new THREE.BufferGeometry()
    const borderMat = new THREE.LineBasicMaterial({ color: EDGE_INK_COLOR })
    const borderLines = new THREE.LineSegments(borderGeo, borderMat)
    borderLines.renderOrder = 3
    root.add(borderLines)
    this.cylLateralEdges = borderLines

    // Top circular cap (Auxiliary #C9F2FF)
    const topCapPivot = new THREE.Group()
    topCapPivot.position.set(0, h, r)
    const topCapGeo = new THREE.CircleGeometry(r, 48)
    const topCapMat = new THREE.MeshStandardMaterial({
      color: FACE_BASE_COLORS.top_cap,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    })
    this.faceMaterials.set('top_cap', topCapMat)
    const topCapMesh = new THREE.Mesh(topCapGeo, topCapMat)
    topCapMesh.rotation.x = -Math.PI / 2
    topCapMesh.position.set(0, 0, -r)
    topCapMesh.castShadow = true
    const topCapEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(topCapGeo),
      new THREE.LineBasicMaterial({ color: EDGE_INK_COLOR }),
    )
    topCapEdge.rotation.x = -Math.PI / 2
    topCapEdge.position.set(0, 0.004, -r)
    topCapPivot.add(topCapMesh, topCapEdge)
    root.add(topCapPivot)
    this.cylTopCapPivot = topCapPivot

    // Bottom circular cap (Auxiliary #C9F2FF)
    const bottomCapPivot = new THREE.Group()
    bottomCapPivot.position.set(0, 0, r)
    const bottomCapGeo = new THREE.CircleGeometry(r, 48)
    const bottomCapMat = new THREE.MeshStandardMaterial({
      color: FACE_BASE_COLORS.bottom_cap,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    })
    this.faceMaterials.set('bottom_cap', bottomCapMat)
    const bottomCapMesh = new THREE.Mesh(bottomCapGeo, bottomCapMat)
    bottomCapMesh.rotation.x = Math.PI / 2
    bottomCapMesh.position.set(0, 0, -r)
    bottomCapMesh.castShadow = true
    const bottomCapEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(bottomCapGeo),
      new THREE.LineBasicMaterial({ color: EDGE_INK_COLOR }),
    )
    bottomCapEdge.rotation.x = Math.PI / 2
    bottomCapEdge.position.set(0, -0.004, -r)
    bottomCapPivot.add(bottomCapMesh, bottomCapEdge)
    root.add(bottomCapPivot)
    this.cylBottomCapPivot = bottomCapPivot
  }

  private mapCylinderSurfacePoint(
    s: number,
    y: number,
    progress: number,
    offset = 0,
  ): THREE.Vector3 {
    const r = this.cylinderDims.radius
    const u = s - Math.PI * r
    const kappa = (1 - progress) / r
    const z0 = r

    if (kappa < 1e-4) {
      return new THREE.Vector3(u, y, z0 + offset)
    }

    const R = 1 / kappa
    const theta = kappa * u
    const effectiveR = R + offset
    const cz = z0 - R
    return new THREE.Vector3(effectiveR * Math.sin(theta), y, cz + effectiveR * Math.cos(theta))
  }

  private mapCylinderOutwardNormal(s: number, progress: number): THREE.Vector3 {
    const r = this.cylinderDims.radius
    const u = s - Math.PI * r
    const kappa = (1 - progress) / r
    if (kappa < 1e-4) {
      return new THREE.Vector3(0, 0, 1)
    }
    const theta = kappa * u
    return new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta)).normalize()
  }

  private updateCylinderDeformation(progress: number) {
    if (!this.cylLateralMesh || !this.cylLateralEdges) return
    const { radius: r, height: h } = this.cylinderDims
    const circumference = 2 * Math.PI * r
    const geo = this.cylLateralMesh.geometry as THREE.PlaneGeometry
    const pos = geo.attributes.position
    if (!pos) return

    const segU = 64
    const segV = 2
    for (let iv = 0; iv <= segV; iv++) {
      const vFrac = 1 - iv / segV
      const y = vFrac * h
      for (let iu = 0; iu <= segU; iu++) {
        const s = (iu / segU) * circumference
        const pt = this.mapCylinderSurfacePoint(s, y, progress, 0)
        const idx = iv * (segU + 1) + iu
        pos.setXYZ(idx, pt.x, pt.y, pt.z)
      }
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()

    const borderPts: THREE.Vector3[] = []
    const steps = 64
    for (let i = 0; i < steps; i++) {
      const s1 = (i / steps) * circumference
      const s2 = ((i + 1) / steps) * circumference
      borderPts.push(
        this.mapCylinderSurfacePoint(s1, h, progress, 0.01),
        this.mapCylinderSurfacePoint(s2, h, progress, 0.01),
        this.mapCylinderSurfacePoint(s1, 0, progress, 0.01),
        this.mapCylinderSurfacePoint(s2, 0, progress, 0.01),
      )
    }
    borderPts.push(
      this.mapCylinderSurfacePoint(0, 0, progress, 0.01),
      this.mapCylinderSurfacePoint(0, h, progress, 0.01),
      this.mapCylinderSurfacePoint(circumference, 0, progress, 0.01),
      this.mapCylinderSurfacePoint(circumference, h, progress, 0.01),
    )
    this.cylLateralEdges.geometry.dispose()
    this.cylLateralEdges.geometry = new THREE.BufferGeometry().setFromPoints(borderPts)

    const capAngle = (Math.PI / 2) * progress
    if (this.cylTopCapPivot) {
      this.cylTopCapPivot.rotation.x = capAngle
    }
    if (this.cylBottomCapPivot) {
      this.cylBottomCapPivot.rotation.x = -capAngle
    }
  }

  private applyUnfoldProgressInternal(progress: number) {
    this.unfoldProgress = Math.max(0, Math.min(1, progress))

    if (this.shape === 'cuboid') {
      if (this.netFoldMode) {
        const foldAngle = (1 - this.unfoldProgress) * (Math.PI / 2)
        for (const node of this.netTreeNodes) {
          if (node.foldAxis === 'x') {
            node.hingeGroup.rotation.x = node.foldSign * foldAngle
          } else if (node.foldAxis === 'z') {
            node.hingeGroup.rotation.z = node.foldSign * foldAngle
          }
        }
      } else {
        const angle = (Math.PI / 2) * this.unfoldProgress
        if (this.cuboidHinges.rightPivot) {
          this.cuboidHinges.rightPivot.rotation.y = -angle
        }
        if (this.cuboidHinges.backPivot) {
          this.cuboidHinges.backPivot.rotation.y = -angle
        }
        if (this.cuboidHinges.leftPivot) {
          this.cuboidHinges.leftPivot.rotation.y = angle
        }
        if (this.cuboidHinges.bottomPivot) {
          this.cuboidHinges.bottomPivot.rotation.x = -angle
        }
        if (this.cuboidHinges.topPivot) {
          if (this.cuboidHinges.topAttachedToLeft) {
            this.cuboidHinges.topPivot.rotation.z = angle
            this.cuboidHinges.topPivot.rotation.x = 0
          } else {
            this.cuboidHinges.topPivot.rotation.x = angle
            this.cuboidHinges.topPivot.rotation.z = 0
          }
        }
      }
    } else {
      this.updateCylinderDeformation(this.unfoldProgress)
    }

    this.updateSoftShadowFootprint()
    this.rebuildEdgeHighlight()
    this.rebuildOverlaysAndLabels()
  }

  // ============================================================================
  // Face & Edge Highlights
  // ============================================================================

  private refreshFaceHighlightColors() {
    for (const [faceId, mat] of this.faceMaterials) {
      const highlight = this.highlightedFaces.get(faceId)
      if (highlight) {
        mat.color.setHex(HIGHLIGHT_FACE_HEX[highlight])
        mat.opacity = 1
      } else {
        mat.color.setHex(FACE_BASE_COLORS[faceId])
        mat.opacity = 0.96
      }
    }
  }

  private rebuildEdgeHighlight() {
    this.clearGroup(this.edgeHighlightGroup)
    if (!this.highlightedEdge || this.netFoldMode) return

    const { edge, label } = this.highlightedEdge
    let p1: THREE.Vector3 | null = null
    let p2: THREE.Vector3 | null = null

    if (this.shape === 'cuboid') {
      const { length: L, width: W, height: H } = this.cuboidDims
      const ox = -L / 2
      const oz = -W / 2
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x + ox, y, z + oz)

      switch (edge) {
        case 'length_x':
          p1 = v(0, 0, W)
          p2 = v(L, 0, W)
          break
        case 'height_y':
        case 'front_right_crease':
          p1 = v(L, 0, W)
          p2 = v(L, H, W)
          break
        case 'width_z':
          p1 = v(0, 0, W)
          p2 = v(0, 0, 0)
          break
        case 'front_top_crease':
          p1 = v(0, H, W)
          p2 = v(L, H, W)
          break
        case 'right_top_crease': {
          const angle = (Math.PI / 2) * this.unfoldProgress
          p1 = v(0, H, W)
          p2 = v(-W * Math.sin(angle), H, W - W * Math.cos(angle))
          break
        }
        default:
          break
      }
    } else {
      const { radius: r, height: h } = this.cylinderDims
      const c = 2 * Math.PI * r
      const pts: THREE.Vector3[] = []
      if (edge === 'cylinder_rim_top' || edge === 'cylinder_rim_bottom') {
        const y = edge === 'cylinder_rim_top' ? h : 0
        for (let i = 0; i <= 48; i++) {
          pts.push(this.mapCylinderSurfacePoint((i / 48) * c, y, this.unfoldProgress, 0.05))
        }
        const curveObj = createPathTube(pts, OPTIMAL_PATH_COLOR, 'solid', 0.075)
        this.edgeHighlightGroup.add(curveObj)
        if (label) {
          const mid = this.mapCylinderSurfacePoint(c / 2, y + 0.55, this.unfoldProgress, 0.25)
          const sprite = createPillCapsuleSprite(label, {
            bgColor: '#D6B8FF',
            borderColor: '#181524',
            textColor: '#181524',
          })
          sprite.position.copy(mid)
          this.edgeHighlightGroup.add(sprite)
        }
        return
      } else if (edge === 'cylinder_seam' || edge === 'height_y') {
        p1 = this.mapCylinderSurfacePoint(0, 0, this.unfoldProgress, 0.05)
        p2 = this.mapCylinderSurfacePoint(0, h, this.unfoldProgress, 0.05)
      }
    }

    if (p1 && p2) {
      const edgeMesh = createPathTube([p1, p2], OPTIMAL_PATH_COLOR, 'solid', 0.08)
      this.edgeHighlightGroup.add(edgeMesh)
      if (label) {
        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5)
        mid.y += 0.45
        const sprite = createPillCapsuleSprite(label, {
          bgColor: '#D6B8FF',
          borderColor: '#181524',
          textColor: '#181524',
        })
        sprite.position.copy(mid)
        this.edgeHighlightGroup.add(sprite)
      }
    }
  }

  // ============================================================================
  // Path Overlays & Outward-Normal Offset Dimension Pill Labels
  // ============================================================================

  private mapCuboidPoint(
    face: 'front' | 'right' | 'top_on_front' | 'left' | 'top_on_left',
    local: THREE.Vector3,
  ): THREE.Vector3 {
    const { length: L, width: W, height: H } = this.cuboidDims
    const ox = -L / 2
    const oz = -W / 2
    const angle = (Math.PI / 2) * this.unfoldProgress
    const p = local.clone()

    if (face === 'front') {
      return new THREE.Vector3(p.x + ox, p.y, W + 0.035 + oz)
    }

    if (face === 'right') {
      p.applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle)
      return new THREE.Vector3(L + p.x + ox, p.y, W + p.z + oz)
    }

    if (face === 'top_on_front') {
      p.applyAxisAngle(new THREE.Vector3(1, 0, 0), angle)
      return new THREE.Vector3(p.x + ox, H + p.y, W + p.z + oz)
    }

    if (face === 'left') {
      p.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle)
      return new THREE.Vector3(p.x + ox, p.y, W + p.z + oz)
    }

    p.applyAxisAngle(new THREE.Vector3(0, 0, 1), angle)
    p.y += H
    p.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle)
    return new THREE.Vector3(p.x + ox, p.y, W + p.z + oz)
  }

  private getCuboidPathPoints(pathId: PathOverlayId): THREE.Vector3[] {
    const { length: L, width: W, height: H } = this.cuboidDims
    const ox = -L / 2
    const oz = -W / 2
    const backendPath = this.cuboidAnalysis?.paths.find((p) => p.pathId === pathId)

    if (pathId === 'front_right') {
      const ratio = backendPath ? backendPath.crossingRatio : L / (L + W)
      const crossY = H * ratio
      const pA = this.mapCuboidPoint('front', new THREE.Vector3(0, 0, 0))
      const pCross = this.mapCuboidPoint('front', new THREE.Vector3(L, crossY, 0))
      const pB = this.mapCuboidPoint('right', new THREE.Vector3(0.035, H, -W))
      return [pA, pCross, pB]
    }

    if (pathId === 'front_top') {
      const ratio = backendPath ? backendPath.crossingRatio : H / (H + W)
      const crossX = L * ratio
      const pA = this.mapCuboidPoint('front', new THREE.Vector3(0, 0, 0))
      const pCross = this.mapCuboidPoint('front', new THREE.Vector3(crossX, H, 0))
      const pB = this.mapCuboidPoint('top_on_front', new THREE.Vector3(L, 0.035, -W))
      return [pA, pCross, pB]
    }

    if (pathId === 'right_top') {
      const ratio = backendPath ? backendPath.crossingRatio : H / (L + H)
      const crossZ = -W * ratio
      const pA = this.mapCuboidPoint('left', new THREE.Vector3(-0.035, 0, 0))
      const pCross = this.mapCuboidPoint('left', new THREE.Vector3(-0.035, H, crossZ))
      const pB = this.mapCuboidPoint('top_on_left', new THREE.Vector3(L, 0.035, -W))
      return [pA, pCross, pB]
    }

    if (pathId === 'interior_chord') {
      return [new THREE.Vector3(ox, 0, W + oz), new THREE.Vector3(L + ox, H, oz)]
    }

    if (pathId === 'manhattan_edges') {
      const p1 = this.mapCuboidPoint('front', new THREE.Vector3(0, 0, 0))
      const p2 = this.mapCuboidPoint('front', new THREE.Vector3(L, 0, 0))
      const p3 = this.mapCuboidPoint('front', new THREE.Vector3(L, H, 0))
      const p4 = this.mapCuboidPoint('right', new THREE.Vector3(0.035, H, -W))
      return [p1, p2, p3, p4]
    }

    return []
  }

  private getCylinderPathPoints(pathId: PathOverlayId): THREE.Vector3[] {
    const { radius: r, height: h, arcFraction } = this.cylinderDims
    const circumference = 2 * Math.PI * r
    const targetArc =
      pathId === 'cylinder_full'
        ? circumference
        : pathId === 'cylinder_half'
          ? circumference * 0.5
          : circumference * arcFraction

    if (pathId === 'interior_chord') {
      const pA = this.mapCylinderSurfacePoint(0, 0, this.unfoldProgress, 0)
      const pB = this.mapCylinderSurfacePoint(
        circumference * arcFraction,
        h,
        this.unfoldProgress,
        0,
      )
      return [pA, pB]
    }

    if (pathId === 'manhattan_edges') {
      const pts: THREE.Vector3[] = []
      const steps = 36
      for (let i = 0; i <= steps; i++) {
        pts.push(this.mapCylinderSurfacePoint((i / steps) * targetArc, 0, this.unfoldProgress, 0.055))
      }
      pts.push(this.mapCylinderSurfacePoint(targetArc, h, this.unfoldProgress, 0.055))
      return pts
    }

    const pts: THREE.Vector3[] = []
    const steps = 64
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      pts.push(this.mapCylinderSurfacePoint(t * targetArc, t * h, this.unfoldProgress, 0.055))
    }
    return pts
  }

  private rebuildOverlaysAndLabels() {
    this.clearGroup(this.overlayGroup)
    this.clearGroup(this.labelGroup)
    this.labelGroup.visible = this.showDimensionLabels

    if (this.shape === 'cuboid' && this.netFoldMode) {
      return
    }

    if (this.shape === 'cuboid') {
      this.buildCuboidOverlaysAndLabels()
    } else {
      this.buildCylinderOverlaysAndLabels()
    }
  }

  private buildCuboidOverlaysAndLabels() {
    const { length: L, width: W, height: H } = this.cuboidDims
    const optimalIds = this.cuboidAnalysis?.optimalPathIds ?? []

    // Ghost comparison wing when comparing right_top & front_top simultaneously while unfolded
    const comparingBothTopModes =
      this.activePaths.length > 1 &&
      this.unfoldProgress > 0.05 &&
      this.activePaths.some((p) => p.pathId === 'right_top') &&
      this.activePaths.some((p) => p.pathId === 'front_top')

    if (comparingBothTopModes) {
      const ghostMat = new THREE.MeshBasicMaterial({
        color: PASTEL_LAVENDER,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
      const ghostGeo = new THREE.PlaneGeometry(L, W)
      const ghost = new THREE.Mesh(ghostGeo, ghostMat)
      const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostGeo),
        new THREE.LineBasicMaterial({ color: EDGE_INK_COLOR, transparent: true, opacity: 0.35 }),
      )
      const ghostGroup = new THREE.Group()
      ghostGroup.add(ghost, ghostEdges)
      const angle = (Math.PI / 2) * this.unfoldProgress
      if (this.cuboidHinges.topAttachedToLeft) {
        const pivot = new THREE.Group()
        pivot.position.set(-L / 2, H, W / 2)
        ghostGroup.rotation.x = -Math.PI / 2
        ghostGroup.position.set(L / 2, 0, -W / 2)
        pivot.add(ghostGroup)
        pivot.rotation.x = angle
        this.overlayGroup.add(pivot)
      } else {
        const lp = new THREE.Group()
        lp.position.set(-L / 2, 0, W / 2)
        const tp = new THREE.Group()
        tp.position.set(0, H, 0)
        ghostGroup.rotation.x = -Math.PI / 2
        ghostGroup.position.set(L / 2, 0, -W / 2)
        tp.add(ghostGroup)
        tp.rotation.z = angle
        lp.add(tp)
        lp.rotation.y = angle
        this.overlayGroup.add(lp)
      }
    }

    // Draw TubeGeometry paths with high contrast against pastel faces
    for (const spec of this.activePaths) {
      const pts = this.getCuboidPathPoints(spec.pathId)
      if (pts.length < 2) continue
      const isCuboidPath =
        spec.pathId === 'front_right' ||
        spec.pathId === 'front_top' ||
        spec.pathId === 'right_top'
      const isOptimal = isCuboidPath && optimalIds.includes(spec.pathId as CuboidPathId)

      // Optimal path uses deep berry crimson #BE185D; non-optimal solid uses deep ink #181524
      const colorHex = isOptimal
        ? OPTIMAL_PATH_COLOR
        : isCuboidPath
          ? INK_PATH_COLOR
          : HIGHLIGHT_PATH_HEX[spec.color]
      const radius = isOptimal ? 0.078 : 0.058
      const pathObj = createPathTube(pts, colorHex, spec.style, radius)
      this.overlayGroup.add(pathObj)

      // Crisp crease crossing sphere
      if (pts.length === 3 && isCuboidPath) {
        const crossPt = pts[1]
        if (crossPt) {
          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(0.115, 14, 14),
            new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35 }),
          )
          dot.position.copy(crossPt)
          dot.renderOrder = 11
          this.overlayGroup.add(dot)
        }
      }
    }

    // Endpoints A and B markers
    const ptA = this.mapCuboidPoint('front', new THREE.Vector3(0, 0, 0))
    const ptB =
      this.activeUnfoldMode === 'front_right'
        ? this.mapCuboidPoint('right', new THREE.Vector3(0.035, H, -W))
        : this.activeUnfoldMode === 'right_top'
          ? this.mapCuboidPoint('top_on_left', new THREE.Vector3(L, 0.035, -W))
          : this.mapCuboidPoint('top_on_front', new THREE.Vector3(L, 0.035, -W))

    const sphereA = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 16),
      new THREE.MeshStandardMaterial({ color: OPTIMAL_PATH_COLOR, roughness: 0.3 }),
    )
    sphereA.position.copy(ptA)
    const sphereB = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 16),
      new THREE.MeshStandardMaterial({ color: EDGE_INK_COLOR, roughness: 0.3 }),
    )
    sphereB.position.copy(ptB)
    this.overlayGroup.add(sphereA, sphereB)

    // ------------------------------------------------------------------------
    // Lightweight Solid Pastel Pill Capsules Offset Along Outward Edge Normals
    // (Separates L on bottom-front, H on front-left, W on right-bottom -> ZERO overlap!)
    // ------------------------------------------------------------------------
    const ox = -L / 2
    const oz = -W / 2

    // Start A pill (#FFB3DE) — outward normal away from front-bottom-left corner
    const normalA = new THREE.Vector3(-0.62, -0.58, 0.52).normalize()
    const labelA = createPillCapsuleSprite('起點 A', {
      bgColor: '#FFB3DE',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.0074,
    })
    labelA.position.copy(ptA).addScaledVector(normalA, 0.92)

    // End B pill (#C9F2FF) — outward normal away from top-back-right (adapts as faces unfold)
    const normalB = new THREE.Vector3(
      0.58,
      0.66,
      this.unfoldProgress > 0.4 ? 0.48 : -0.48,
    ).normalize()
    const labelB = createPillCapsuleSprite('終點 B', {
      bgColor: '#C9F2FF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.0074,
    })
    labelB.position.copy(ptB).addScaledVector(normalB, 0.92)

    // L pill: front-bottom edge midpoint (L/2, 0, W), pushed outward along (0, -0.48, +0.88)
    const midL = new THREE.Vector3(L / 2 + ox, 0, W + oz)
    const normalL = new THREE.Vector3(0, -0.48, 0.88).normalize()
    const labelL = createPillCapsuleSprite(`L = ${L}`, {
      bgColor: '#FFFFFF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.007,
    })
    labelL.position.copy(midL).addScaledVector(normalL, 0.78)

    // H pill: front-LEFT vertical edge midpoint (0, H/2, W), pushed outward along (-0.82, 0, +0.57)
    // Placed on left vertical edge so it NEVER collides with W on the right edge while rotating!
    const midH = new THREE.Vector3(ox, H / 2, W + oz)
    const normalH = new THREE.Vector3(-0.82, 0.08, 0.56).normalize()
    const labelH = createPillCapsuleSprite(`H = ${H}`, {
      bgColor: '#FFFFFF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.007,
    })
    labelH.position.copy(midH).addScaledVector(normalH, 0.88)

    // W pill: right-bottom depth edge midpoint on rightPivot, pushed outward along rotated right-bottom normal
    const angle = (Math.PI / 2) * this.unfoldProgress
    const wLocalMid = new THREE.Vector3(0, 0, -W / 2)
    const wLocalNormal = new THREE.Vector3(0.84, -0.54, 0).normalize()
    const wLocalPos = wLocalMid.addScaledVector(wLocalNormal, 0.84)
    wLocalPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle)
    const labelW = createPillCapsuleSprite(`W = ${W}`, {
      bgColor: '#FFFFFF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.007,
    })
    labelW.position.set(L + wLocalPos.x + ox, wLocalPos.y, W + wLocalPos.z + oz)

    this.labelGroup.add(labelA, labelB, labelL, labelH, labelW)
  }

  private buildCylinderOverlaysAndLabels() {
    const { radius: r, height: h, arcFraction } = this.cylinderDims
    const circumference = 2 * Math.PI * r
    const targetArc = circumference * arcFraction

    for (const spec of this.activePaths) {
      const pts = this.getCylinderPathPoints(spec.pathId)
      if (pts.length < 2) continue
      const isMain = spec.pathId === 'cylinder_half' || spec.pathId === 'cylinder_full'
      const colorHex = isMain ? OPTIMAL_PATH_COLOR : HIGHLIGHT_PATH_HEX[spec.color]
      const pathObj = createPathTube(pts, colorHex, spec.style, isMain ? 0.082 : 0.062)
      this.overlayGroup.add(pathObj)
    }

    const ptA = this.mapCylinderSurfacePoint(0, 0, this.unfoldProgress, 0.06)
    const ptB = this.mapCylinderSurfacePoint(targetArc, h, this.unfoldProgress, 0.06)

    const sphereA = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 16),
      new THREE.MeshStandardMaterial({ color: OPTIMAL_PATH_COLOR, roughness: 0.3 }),
    )
    sphereA.position.copy(ptA)
    const sphereB = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 16),
      new THREE.MeshStandardMaterial({ color: EDGE_INK_COLOR, roughness: 0.3 }),
    )
    sphereB.position.copy(ptB)
    this.overlayGroup.add(sphereA, sphereB)

    // Outward-normal offset pill capsules for A, B, h, r/2πr
    const nA = this.mapCylinderOutwardNormal(0, this.unfoldProgress)
      .add(new THREE.Vector3(-0.35, -0.55, 0))
      .normalize()
    const labelA = createPillCapsuleSprite('起點 A', {
      bgColor: '#FFB3DE',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.0085,
    })
    labelA.position.copy(ptA).addScaledVector(nA, 1.0)

    const nB = this.mapCylinderOutwardNormal(targetArc, this.unfoldProgress)
      .add(new THREE.Vector3(0.3, 0.65, 0))
      .normalize()
    const labelB = createPillCapsuleSprite('終點 B', {
      bgColor: '#C9F2FF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.0085,
    })
    labelB.position.copy(ptB).addScaledVector(nB, 1.0)

    // h pill offset outward along right vertical edge
    const midSeam = this.mapCylinderSurfacePoint(circumference, h / 2, this.unfoldProgress, 0)
    const nH = this.mapCylinderOutwardNormal(circumference, this.unfoldProgress)
      .add(new THREE.Vector3(0.85, 0, 0.2))
      .normalize()
    const labelH = createPillCapsuleSprite(`h = ${h}`, {
      bgColor: '#FFFFFF',
      textColor: '#181524',
      borderColor: '#181524',
      scale: 0.008,
    })
    labelH.position.copy(midSeam).addScaledVector(nH, 1.05)

    // r / 2πr pill offset outward along front-bottom normal
    const midBottom = this.mapCylinderSurfacePoint(circumference / 2, 0, this.unfoldProgress, 0)
    const nR = new THREE.Vector3(0, -0.52, 0.85).normalize()
    const labelR = createPillCapsuleSprite(
      this.unfoldProgress > 0.55 ? `2πr ≈ ${(2 * Math.PI * r).toFixed(2)}` : `r = ${r}`,
      {
        bgColor: '#FFFFFF',
        textColor: '#181524',
        borderColor: '#181524',
        scale: 0.008,
      },
    )
    labelR.position.copy(midBottom).addScaledVector(nR, 0.96)

    this.labelGroup.add(labelA, labelB, labelH, labelR)
  }

  // ============================================================================
  // Complete WebGL Cleanup (onBeforeUnmount)
  // ============================================================================

  public dispose() {
    if (this.disposed) return
    this.disposed = true

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    if (this.unfoldTween) {
      this.unfoldTween.resolve()
      this.unfoldTween = null
    }
    if (this.cameraTween) {
      this.cameraTween.resolve()
      this.cameraTween = null
    }

    this.resizeObserver.disconnect()
    this.controls.dispose()

    disposeObject3D(this.scene)
    this.renderer.dispose()

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}
