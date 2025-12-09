import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { lerp } from '../utils/math';

interface SantaProps {
  mixFactor: number;
  phaseOffset?: number; // Starting angle offset
  yOffset?: number; // Base height offset
  radiusScale?: number; // Multiplier for orbit radius
  speed?: number; // Speed multiplier
}

const Santa: React.FC<SantaProps> = ({ 
    mixFactor, 
    phaseOffset = 0, 
    yOffset = 0, 
    radiusScale = 1,
    speed = 1.0 
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const sleighRef = useRef<THREE.Group>(null);
  const currentMixRef = useRef(1);
  const timeRef = useRef(0);

  // Materials
  const materials = useMemo(() => ({
    red: new THREE.MeshStandardMaterial({ color: '#D32F2F', roughness: 0.3 }),
    white: new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: '#FFCCAA', roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: '#FFD700', metalness: 0.8, roughness: 0.2 }),
    brown: new THREE.MeshStandardMaterial({ color: '#5D4037', roughness: 0.8 }),
    black: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.5 })
  }), []);

  useFrame((state, delta) => {
    if (!groupRef.current || !sleighRef.current) return;

    const lerpSpeed = 2.0 * delta;
    currentMixRef.current = lerp(currentMixRef.current, mixFactor, lerpSpeed);
    const t = currentMixRef.current;

    // Orbit Logic
    // Base speed 0.8 rad/s, modified by prop
    timeRef.current += delta * 0.8 * speed; 
    
    // Radius logic:
    // Chaos (t=0): Large radius (25)
    // Formed (t=1): Close radius (12)
    const baseRadius = lerp(25, 12, t);
    const radius = baseRadius * radiusScale;
    
    const bobbing = Math.sin(timeRef.current * 1.5 + phaseOffset) * 1.5;
    const height = 2 + yOffset + bobbing; 

    // Apply phase offset to current angle
    const angle = timeRef.current + phaseOffset;
    
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    groupRef.current.position.set(x, height, z);
    
    // Look forward along the tangent
    const nextX = Math.cos(angle + 0.1) * radius;
    const nextZ = Math.sin(angle + 0.1) * radius;
    groupRef.current.lookAt(nextX, height, nextZ);

    // Bank turn effect
    sleighRef.current.rotation.z = -0.3; // Lean into the turn
    
    const scale = 0.8;
    groupRef.current.scale.setScalar(scale);
  });

  return (
    <group ref={groupRef}>
      <group ref={sleighRef}>
        
        {/* --- Sleigh --- */}
        {/* Base */}
        <mesh position={[0, 0, 0]} material={materials.red}>
            <boxGeometry args={[1.8, 0.8, 1.2]} />
        </mesh>
        {/* Gold Trim */}
        <mesh position={[0, 0.45, 0]} material={materials.gold}>
            <boxGeometry args={[1.9, 0.1, 1.3]} />
        </mesh>
        {/* Runners (Skis) */}
        <group position={[0, -0.6, 0]}>
            <mesh position={[0, 0, 0.4]} material={materials.gold}>
                <boxGeometry args={[2.2, 0.1, 0.1]} />
            </mesh>
            <mesh position={[0, 0, -0.4]} material={materials.gold}>
                <boxGeometry args={[2.2, 0.1, 0.1]} />
            </mesh>
            {/* Struts */}
            <mesh position={[0.5, 0.3, 0.4]} material={materials.brown}><cylinderGeometry args={[0.05, 0.05, 0.6]} /></mesh>
            <mesh position={[-0.5, 0.3, 0.4]} material={materials.brown}><cylinderGeometry args={[0.05, 0.05, 0.6]} /></mesh>
            <mesh position={[0.5, 0.3, -0.4]} material={materials.brown}><cylinderGeometry args={[0.05, 0.05, 0.6]} /></mesh>
            <mesh position={[-0.5, 0.3, -0.4]} material={materials.brown}><cylinderGeometry args={[0.05, 0.05, 0.6]} /></mesh>
        </group>

        {/* --- Santa --- */}
        <group position={[-0.2, 0.6, 0]}>
            {/* Body */}
            <mesh position={[0, 0, 0]} material={materials.red}>
                <sphereGeometry args={[0.5, 16, 16]} />
            </mesh>
            {/* Head */}
            <mesh position={[0, 0.5, 0]} material={materials.skin}>
                <sphereGeometry args={[0.25, 16, 16]} />
            </mesh>
            {/* Beard */}
            <mesh position={[0.15, 0.4, 0]} rotation={[0, 0, -0.2]} material={materials.white}>
                <coneGeometry args={[0.2, 0.3, 16]} />
            </mesh>
            {/* Hat */}
            <group position={[0, 0.7, 0]} rotation={[0, 0, -0.2]}>
                <mesh material={materials.red}>
                    <coneGeometry args={[0.26, 0.5, 16]} />
                </mesh>
                <mesh position={[0, -0.25, 0]} material={materials.white}>
                    <torusGeometry args={[0.26, 0.08, 8, 16]} />
                </mesh>
                <mesh position={[0, 0.25, 0]} material={materials.white}>
                    <sphereGeometry args={[0.08]} />
                </mesh>
            </group>
        </group>

        {/* --- Sack of Toys --- */}
        <mesh position={[-0.7, 0.6, 0]} rotation={[0, 0, 0.2]} material={materials.brown}>
            <sphereGeometry args={[0.45, 12, 12]} />
        </mesh>

        {/* --- Light source attached to sleigh --- */}
        <pointLight color="#ffaa00" intensity={2} distance={8} decay={2} position={[1, 0.5, 0]} />
        
      </group>
    </group>
  );
};

export default Santa;