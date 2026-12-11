import { Html, Float } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Agent } from '../../store/useAgentStore';

type Props = {
  agent: Agent;
  selected: boolean;
  onSelect: (id: string) => void;
};

const skin = new THREE.Color('#d5a987');
const AISLE_Z = 3.15;
const CHAIR_OFFSET = 0.46;

export function AgentMesh({ agent, selected, onSelect }: Props) {
  const world = useRef<THREE.Group>(null);
  const group = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);
  const leftArm = useRef<THREE.Group>(null);
  const rightArm = useRef<THREE.Group>(null);
  const leftLeg = useRef<THREE.Group>(null);
  const rightLeg = useRef<THREE.Group>(null);
  const path = useRef<THREE.Vector3[]>([]);
  const previousIssue = useRef(agent.issue);
  const accent = useMemo(() => new THREE.Color(agent.accent), [agent.accent]);
  const phase = useMemo(() => agent.id.split('').reduce((sum, character) => sum + character.charCodeAt(0), 0) * 0.17, [agent.id]);

  useEffect(() => {
    if (!world.current || previousIssue.current === agent.issue) return;
    previousIssue.current = agent.issue;
    if (agent.issue === 'BEKLEMEDE') return;
    const current = world.current.position;
    const [targetX, targetY, targetZ] = agent.position;
    const approachZ = targetZ + (targetZ < 0 ? CHAIR_OFFSET : -CHAIR_OFFSET);
    path.current = [
      new THREE.Vector3(current.x, targetY, AISLE_Z),
      new THREE.Vector3(targetX, targetY, AISLE_Z),
      new THREE.Vector3(targetX, targetY, approachZ),
      new THREE.Vector3(targetX, targetY, targetZ),
    ];
  }, [agent.issue, agent.position]);

  useFrame(({ clock }, delta) => {
    if (!group.current || !world.current) return;
    const safeDelta = Math.min(delta, 1 / 20);
    const smoothing = 1 - Math.exp(-safeDelta * 8);
    const waypoint = path.current[0];
    const walking = !!waypoint;
    if (waypoint) {
      const direction = waypoint.clone().sub(world.current.position);
      const distance = direction.length();
      if (distance < 0.045) path.current.shift();
      else {
        direction.normalize();
        world.current.position.addScaledVector(direction, Math.min(distance, safeDelta * 2.15));
        world.current.rotation.y = THREE.MathUtils.lerp(world.current.rotation.y, Math.atan2(direction.x, direction.z), smoothing);
      }
    } else {
      world.current.rotation.y = THREE.MathUtils.lerp(world.current.rotation.y, 0, smoothing * 0.7);
    }
    const pulse = Math.sin(clock.elapsedTime * (walking ? 8 : 1.55) + phase) * (walking ? 0.035 : 0.014);
    group.current.position.y = THREE.MathUtils.lerp(group.current.position.y, pulse, smoothing);
    if (torso.current) torso.current.rotation.y = THREE.MathUtils.lerp(torso.current.rotation.y, Math.sin(clock.elapsedTime * 0.72 + phase) * 0.03, smoothing);
    if (head.current) head.current.rotation.y = THREE.MathUtils.lerp(head.current.rotation.y, Math.sin(clock.elapsedTime * 0.44 + phase) * 0.12, smoothing * 0.72);
    if (leftArm.current && rightArm.current) {
      const motion = Math.sin(clock.elapsedTime * (walking ? 8 : 7.4) + phase) * (walking ? 0.5 : 0.1);
      leftArm.current.rotation.x = THREE.MathUtils.lerp(leftArm.current.rotation.x, walking ? motion : -0.82 + motion, smoothing);
      rightArm.current.rotation.x = THREE.MathUtils.lerp(rightArm.current.rotation.x, walking ? -motion : -0.82 - motion, smoothing);
    }
    if (leftLeg.current && rightLeg.current) {
      const stride = walking ? Math.sin(clock.elapsedTime * 8 + phase) * 0.42 : 0;
      leftLeg.current.rotation.x = THREE.MathUtils.lerp(leftLeg.current.rotation.x, stride, smoothing);
      rightLeg.current.rotation.x = THREE.MathUtils.lerp(rightLeg.current.rotation.x, -stride, smoothing);
    }
  });

  return (
    <group ref={world} position={agent.position}>
      <group
        ref={group}
        onClick={(event) => { event.stopPropagation(); onSelect(agent.id); }}
        onPointerEnter={() => { document.body.style.cursor = 'pointer'; }}
        onPointerLeave={() => { document.body.style.cursor = ''; }}
      >
        <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.43, selected ? 0.57 : 0.49, 48]} />
          <meshBasicMaterial color={accent} transparent opacity={selected ? 0.92 : 0.22} toneMapped={false} />
        </mesh>
        {selected && (
          <Float speed={2} floatIntensity={0.08}>
            <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.64, 0.67, 48]} />
              <meshBasicMaterial color={accent} transparent opacity={0.55} toneMapped={false} />
            </mesh>
          </Float>
        )}

        <mesh ref={torso} position={[0, 0.98, 0]} castShadow>
          <capsuleGeometry args={[0.19, 0.38, 8, 16]} />
          <meshStandardMaterial color="#27334b" metalness={0.26} roughness={0.34} />
        </mesh>
        <mesh ref={head} position={[0, 1.43, 0]} castShadow>
          <sphereGeometry args={[0.205, 24, 20]} />
          <meshStandardMaterial color={skin} roughness={0.72} />
        </mesh>
        <mesh position={[0, 1.57, -0.02]} scale={[1.02, 0.45, 1.03]} castShadow>
          <sphereGeometry args={[0.21, 20, 16]} />
          <meshStandardMaterial color="#11131b" roughness={0.78} />
        </mesh>
        <mesh position={[0, 1.12, 0.19]}>
          <boxGeometry args={[0.2, 0.06, 0.025]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={2.2} toneMapped={false} />
        </mesh>

        {[-1, 1].map((side) => (
          <group key={side} ref={side < 0 ? leftArm : rightArm} position={[side * 0.25, 1.13, 0.02]}>
            <mesh position={[side * 0.05, -0.18, 0.16]} rotation={[0, 0, side * -0.1]} castShadow>
              <capsuleGeometry args={[0.065, 0.34, 6, 10]} />
              <meshStandardMaterial color="#33415d" roughness={0.46} />
            </mesh>
          </group>
        ))}
        {[-1, 1].map((side) => (
          <group key={side} ref={side < 0 ? leftLeg : rightLeg} position={[side * 0.12, 0.69, 0]}>
            <mesh position={[0, -0.21, 0]} rotation={[0, 0, side * -0.04]} castShadow>
              <capsuleGeometry args={[0.08, 0.48, 6, 10]} />
              <meshStandardMaterial color="#1c273d" roughness={0.58} />
            </mesh>
          </group>
        ))}

        <Html position={[0, 1.95, 0]} center distanceFactor={10.5} transform occlude={false} zIndexRange={[2, 0]}>
          <button className={`syn-agent-badge${selected ? ' is-selected' : ''}`} style={{ '--agent': agent.accent } as React.CSSProperties} onClick={(event) => { event.stopPropagation(); onSelect(agent.id); }}>
            <span className="syn-agent-badge-top"><i />{agent.issue}<b>{agent.cli}</b></span>
            <strong>{agent.name}</strong>
            <small>{agent.thought}</small>
          </button>
        </Html>
      </group>
    </group>
  );
}

