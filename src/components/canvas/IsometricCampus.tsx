import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Float, Grid, Html, Lightformer, OrbitControls, RoundedBox, Sparkles } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { Hand, RotateCcw } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { AgentMesh } from '../agents/AgentMesh';
import { useAgentStore } from '../../store/useAgentStore';

type CameraTransition = {
  active: boolean;
  elapsed: number;
  duration: number;
  fromPosition: THREE.Vector3;
  toPosition: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromZoom: number;
  toZoom: number;
};

function responsiveCameraZoom(width: number) {
  return THREE.MathUtils.clamp(width / 21, 48, 112);
}

function CameraController({ selectedPosition, resetSignal, onModeChange }: { selectedPosition?: [number, number, number]; resetSignal: number; onModeChange: (mode: 'auto' | 'manual') => void }) {
  const { camera, size } = useThree();
  const controls = useRef<any>(null);
  const userControlled = useRef(false);
  const transition = useRef<CameraTransition>({
    active: false,
    elapsed: 0,
    duration: 0.72,
    fromPosition: new THREE.Vector3(),
    toPosition: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
    fromZoom: 56,
    toZoom: 56,
  });

  const selectionKey = selectedPosition?.join(':') ?? 'campus';

  useEffect(() => {
    const orbit = controls.current;
    if (!orbit || !(camera instanceof THREE.OrthographicCamera)) return;

    const focused = Boolean(selectedPosition);
    const toTarget = selectedPosition
      ? new THREE.Vector3(selectedPosition[0], 0.72, selectedPosition[2])
      : new THREE.Vector3(0, 0.35, 0);
    const offset = focused ? new THREE.Vector3(7.4, 6.1, 7.4) : new THREE.Vector3(11.8, 9.2, 11.8);
    const next = transition.current;
    next.active = true;
    next.elapsed = 0;
    next.duration = focused ? 0.62 : 0.76;
    next.fromPosition.copy(camera.position);
    next.toPosition.copy(toTarget).add(offset);
    next.fromTarget.copy(orbit.target);
    next.toTarget.copy(toTarget);
    next.fromZoom = camera.zoom;
    next.toZoom = responsiveCameraZoom(size.width) * (focused ? 1.08 : 1);
    userControlled.current = false;
    onModeChange('auto');
  }, [camera, onModeChange, resetSignal, selectionKey, size.width]);

  useFrame((_, delta) => {
    const orbit = controls.current;
    const next = transition.current;
    if (!orbit || !next.active || userControlled.current || !(camera instanceof THREE.OrthographicCamera)) return;

    next.elapsed = Math.min(next.elapsed + Math.min(delta, 1 / 20), next.duration);
    const progress = next.elapsed / next.duration;
    const eased = 1 - Math.pow(1 - progress, 3);
    camera.position.lerpVectors(next.fromPosition, next.toPosition, eased);
    orbit.target.lerpVectors(next.fromTarget, next.toTarget, eased);
    camera.zoom = THREE.MathUtils.lerp(next.fromZoom, next.toZoom, eased);
    camera.updateProjectionMatrix();
    orbit.update();
    if (progress >= 1) next.active = false;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      enablePan
      enableRotate
      enableZoom
      screenSpacePanning
      dampingFactor={0.09}
      rotateSpeed={0.55}
      panSpeed={0.78}
      zoomSpeed={0.82}
      keyPanSpeed={18}
      minZoom={32}
      maxZoom={148}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.06}
      onStart={() => {
        userControlled.current = true;
        transition.current.active = false;
        onModeChange('manual');
      }}
    />
  );
}

function Desk({ position, accent, label }: { position: [number, number, number]; accent: string; label: string }) {
  return (
    <group position={position}>
      <RoundedBox args={[1.35, 0.08, 0.72]} radius={0.055} smoothness={3} position={[0, 0.72, 0.5]} castShadow receiveShadow>
        <meshStandardMaterial color="#111827" metalness={0.7} roughness={0.27} />
      </RoundedBox>
      {[-0.53, 0.53].map((x) => <mesh key={x} position={[x, 0.36, 0.5]} castShadow><boxGeometry args={[0.06, 0.72, 0.55]} /><meshStandardMaterial color="#080d17" metalness={0.85} roughness={0.35} /></mesh>)}
      <group position={[0, 1.09, 0.63]} rotation={[-0.12, 0, 0]}>
        <RoundedBox args={[0.77, 0.46, 0.035]} radius={0.035} smoothness={3} castShadow>
          <meshStandardMaterial color="#050915" metalness={0.45} roughness={0.22} />
        </RoundedBox>
        <mesh position={[0, 0, -0.021]}>
          <planeGeometry args={[0.69, 0.38]} />
          <meshBasicMaterial color={accent} transparent opacity={0.52} toneMapped={false} />
        </mesh>
        <Html position={[0, 0, -0.03]} transform distanceFactor={7} center>
          <div className="syn-monitor"><span>{label}</span><i /><i /><i /></div>
        </Html>
      </group>
      <mesh position={[0, 0.94, 0.63]}><cylinderGeometry args={[0.035, 0.045, 0.27, 12]} /><meshStandardMaterial color="#30394c" metalness={0.9} /></mesh>
      <group position={[0, 0.29, -0.18]}>
        <RoundedBox args={[0.54, 0.08, 0.5]} radius={0.07} smoothness={3}><meshStandardMaterial color="#172033" roughness={0.65} /></RoundedBox>
        <mesh position={[0, 0.35, 0.22]} rotation={[-0.16, 0, 0]}><boxGeometry args={[0.5, 0.62, 0.07]} /><meshStandardMaterial color="#111827" roughness={0.6} /></mesh>
      </group>
    </group>
  );
}

function ServerRack({ position, accent = '#45e8ff' }: { position: [number, number, number]; accent?: string }) {
  return (
    <group position={position}>
      <RoundedBox args={[0.72, 2.1, 0.7]} radius={0.06} smoothness={3} position={[0, 1.05, 0]} castShadow>
        <meshStandardMaterial color="#080d16" metalness={0.82} roughness={0.24} />
      </RoundedBox>
      {Array.from({ length: 8 }).map((_, index) => (
        <group key={index} position={[0, 0.35 + index * 0.21, -0.36]}>
          <mesh><boxGeometry args={[0.59, 0.14, 0.025]} /><meshStandardMaterial color="#131d2b" metalness={0.7} /></mesh>
          <mesh position={[0.2, 0, -0.018]}><boxGeometry args={[0.12, 0.025, 0.012]} /><meshBasicMaterial color={index % 3 ? accent : '#68ff98'} toneMapped={false} /></mesh>
        </group>
      ))}
    </group>
  );
}

function CampusScene({ resetSignal, onModeChange }: { resetSignal: number; onModeChange: (mode: 'auto' | 'manual') => void }) {
  const agents = useAgentStore((state) => state.agents);
  const selectedAgentId = useAgentStore((state) => state.selectedAgentId);
  const selectAgent = useAgentStore((state) => state.selectAgent);
  const selected = agents.find((agent) => agent.id === selectedAgentId);
  const accentColors = useMemo(() => agents.map((agent) => agent.accent), [agents]);

  return (
    <>
      <color attach="background" args={['#030711']} />
      <fog attach="fog" args={['#030711', 16, 31]} />
      <ambientLight intensity={0.78} color="#91a9ff" />
      <hemisphereLight args={['#b8dcff', '#07101d', 1.15]} />
      <directionalLight position={[6, 12, 7]} intensity={3.8} color="#edf4ff" castShadow shadow-mapSize={[1024, 1024]} />
      <pointLight position={[-5, 4, -2]} color="#754cff" intensity={32} distance={10} />
      <pointLight position={[4, 3, 1]} color="#18e6ff" intensity={30} distance={9} />
      <CameraController selectedPosition={selected?.position} resetSignal={resetSignal} onModeChange={onModeChange} />

      <group onPointerMissed={() => selectAgent(null)}>
        <RoundedBox args={[13.4, 0.34, 9.3]} radius={0.28} smoothness={5} position={[0, -0.21, 0]} receiveShadow>
          <meshStandardMaterial color="#0b1626" metalness={0.62} roughness={0.28} />
        </RoundedBox>
        <Grid position={[0, -0.025, 0]} args={[13, 9]} cellSize={0.52} cellThickness={0.45} cellColor="#12365d" sectionSize={2.08} sectionThickness={1.1} sectionColor="#285589" fadeDistance={16} fadeStrength={1.5} infiniteGrid={false} />

        <mesh position={[0, 1.25, -4.18]}>
          <boxGeometry args={[11.7, 2.5, 0.04]} />
          <meshPhysicalMaterial color="#0f2942" transparent opacity={0.18} transmission={0.77} roughness={0.08} metalness={0.15} thickness={0.7} />
        </mesh>
        {[-3.25, 3.25].map((x) => <mesh key={x} position={[x, 1.03, -0.05]}><boxGeometry args={[0.035, 2.05, 7.5]} /><meshPhysicalMaterial color="#4eaeff" transparent opacity={0.16} transmission={0.8} roughness={0.06} thickness={0.5} /></mesh>)}

        {agents.slice(0, 6).map((agent) => <Desk key={agent.id} position={agent.position} accent={agent.accent} label={agent.issue} />)}
        <group position={[4.8, 0, 0.28]}>
          <ServerRack position={[-0.78, 0, 0]} accent="#52f7e8" />
          <ServerRack position={[0, 0, 0]} accent="#6c92ff" />
          <ServerRack position={[0.78, 0, 0]} accent="#b476ff" />
        </group>

        {agents.map((agent) => <AgentMesh key={agent.id} agent={agent} selected={agent.id === selectedAgentId} onSelect={selectAgent} />)}

        {[-4.8, -1.7, 1.6, 4.8].map((x, index) => (
          <Float key={x} speed={1.2 + index * 0.1} floatIntensity={0.08}>
            <group position={[x, 3.7, index === 3 ? 0 : -0.8]}>
              <mesh><cylinderGeometry args={[0.48, 0.66, 0.06, 32]} /><meshStandardMaterial color="#111827" metalness={0.9} roughness={0.18} /></mesh>
              <pointLight color={accentColors[index]} intensity={14} distance={5} position={[0, -0.18, 0]} />
              <mesh position={[0, -0.045, 0]}><circleGeometry args={[0.48, 32]} /><meshBasicMaterial color={accentColors[index]} transparent opacity={0.65} toneMapped={false} /></mesh>
            </group>
          </Float>
        ))}

        <Html position={[-5.7, 0.08, 3.52]} transform distanceFactor={10}>
          <div className="syn-zone-label"><i />AUTONOMOUS CAMPUS // SECTOR 07</div>
        </Html>
        <Sparkles count={48} scale={[13, 4, 9]} size={1.1} speed={0.16} opacity={0.34} color="#74c6ff" />
      </group>

      <ContactShadows position={[0, -0.025, 0]} opacity={0.6} scale={17} blur={2.5} far={6} color="#00040b" />
      <Environment resolution={64}>
        <Lightformer intensity={2} color="#7b91ff" position={[0, 8, 2]} scale={[8, 2, 1]} />
        <Lightformer intensity={1.5} color="#00d9ff" position={[-8, 2, 0]} rotation={[0, Math.PI / 2, 0]} scale={[4, 1, 1]} />
      </Environment>
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.72} intensity={0.68} radius={0.72} />
        <Vignette eskil={false} offset={0.18} darkness={0.72} />
      </EffectComposer>
    </>
  );
}

export function IsometricCampus() {
  const [resetSignal, setResetSignal] = useState(0);
  const [cameraMode, setCameraMode] = useState<'auto' | 'manual'>('auto');
  const [foreground, setForeground] = useState(() => !document.hidden && document.hasFocus());
  const selectAgent = useAgentStore((state) => state.selectAgent);
  useEffect(() => {
    const update = () => setForeground(!document.hidden && document.hasFocus());
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
    };
  }, []);

  const resetView = () => {
    selectAgent(null);
    setResetSignal((value) => value + 1);
  };

  return (
    <div className="syn-campus" aria-label="Synapse OS 3D agent campus" data-camera-mode={cameraMode}>
      <Canvas shadows orthographic frameloop={foreground ? 'always' : 'never'} camera={{ position: [13, 10, 13], zoom: 56, near: 0.1, far: 80 }} dpr={[1, 1.25]} performance={{ min: 0.55 }} gl={{ antialias: true, alpha: false }} onPointerMissed={() => selectAgent(null)}>
        <CampusScene resetSignal={resetSignal} onModeChange={setCameraMode} />
      </Canvas>
      <div className="syn-camera-controls" aria-label="3D view controls">
        <span><Hand size={13} />Free camera</span>
        <button type="button" onClick={resetView} aria-label="Reset the campus view" title="Reset the campus view"><RotateCcw size={14} />Reset</button>
      </div>
      <div className="syn-campus-hint"><span>Left drag</span> rotate · <span>Right drag</span> pan · <span>Wheel</span> zoom</div>
    </div>
  );
}

