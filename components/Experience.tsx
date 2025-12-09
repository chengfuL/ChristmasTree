
import React, { useRef, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Stars, Sparkles } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import Foliage from './Foliage';
import Ornaments from './Ornaments';
import SpiralLights from './SpiralLights';
import Snow from './Snow';
import TopStar from './TopStar';
import Santa from './Santa';
import { TreeColors, GestureType } from '../types';

interface ExperienceProps {
  mixFactor: number;
  colors: TreeColors;
  inputRef: React.MutableRefObject<{ x: number, y: number, isDetected: boolean, handSize: number, gesture: GestureType }>;
  userImages?: string[];
  signatureText?: string;
}

const BALL_COLORS = ['#FF0000', '#00FF00', '#0000FF'];
const BOX_COLORS = ['#FF0000', '#00FF00', '#0000FF'];
const STAR_COLORS = ['#FFD700', '#FDB931']; 
const CRYSTAL_COLORS = ['#F0F8FF', '#E0FFFF', '#B0E0E6']; 
const CANDY_COLORS = ['#FFFFFF']; 

// --- Interaction Ring Component ---
const InteractionRing: React.FC<{ 
    inputRef: React.MutableRefObject<{ x: number, y: number, isDetected: boolean, gesture: GestureType }>,
    ringStateRef: React.MutableRefObject<{ isHovering: boolean }>
}> = ({ inputRef, ringStateRef }) => {
    const meshRef = useRef<THREE.Group>(null);
    const outerRingRef = useRef<THREE.Mesh>(null);
    const innerRingRef = useRef<THREE.Mesh>(null);
    
    const { camera } = useThree();
    const vec = useMemo(() => new THREE.Vector3(), []);

    useFrame((state, delta) => {
        if (!meshRef.current || !outerRingRef.current || !innerRingRef.current) return;

        const { x, y, isDetected, gesture } = inputRef.current;
        const isPinching = isDetected && gesture === 'PINCH';
        const isHovering = ringStateRef.current.isHovering;

        // Visibility Transition
        const targetScale = isPinching ? (isHovering ? 1.2 : 1.0) : 0;
        meshRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), delta * 15);
        
        if (targetScale < 0.01 && !isPinching) {
            meshRef.current.visible = false;
            return;
        }
        meshRef.current.visible = true;

        // Position Follow Logic
        const dist = 15; // Distance from camera
        vec.set(x, y, 0.5); 
        vec.unproject(camera);
        vec.sub(camera.position).normalize();
        
        const targetPos = camera.position.clone().add(vec.multiplyScalar(dist));
        
        // Smooth movement
        meshRef.current.position.lerp(targetPos, delta * 25);
        meshRef.current.lookAt(camera.position);
        
        // Visual Feedback (Color)
        // Outer Ring: Gold normally, Cyan when hovering
        const outerMat = outerRingRef.current.material as THREE.MeshBasicMaterial;
        const targetColor = isHovering ? new THREE.Color("#00FFFF") : new THREE.Color("#FFD700");
        outerMat.color.lerp(targetColor, delta * 10);
        
        // Inner Ring pulse
        if (isHovering) {
            innerRingRef.current.scale.setScalar(0.8 + Math.sin(state.clock.elapsedTime * 10) * 0.1);
            (innerRingRef.current.material as THREE.MeshBasicMaterial).color.set("#00FFFF");
        } else {
            innerRingRef.current.scale.setScalar(1.0);
            (innerRingRef.current.material as THREE.MeshBasicMaterial).color.set("#FFFFFF");
        }
    });

    return (
        <group ref={meshRef} visible={false}>
            {/* Outer Ring */}
            <mesh ref={outerRingRef}>
                <torusGeometry args={[0.5, 0.04, 16, 64]} />
                <meshBasicMaterial color="#FFD700" transparent opacity={0.9} />
            </mesh>
            {/* Inner Ring (Focus) */}
            <mesh ref={innerRingRef} scale={[0.5, 0.5, 0.5]}>
                 <torusGeometry args={[0.3, 0.02, 16, 64]} />
                 <meshBasicMaterial color="#FFFFFF" transparent opacity={0.6} />
            </mesh>
        </group>
    );
};

const SceneController: React.FC<{ 
    inputRef: React.MutableRefObject<{ x: number, y: number, isDetected?: boolean, handSize?: number, gesture?: GestureType }>, 
    groupRef: React.RefObject<THREE.Group> 
}> = ({ inputRef, groupRef }) => {
    const { camera, gl } = useThree();
    const vec = useMemo(() => new THREE.Vector3(), []);
    
    // Interaction State
    const zoomTarget = useRef(32); 
    const isDragging = useRef(false);
    const lastPointerX = useRef(0);
    const lastTouchDistance = useRef<number | null>(null);
    
    // Physics State
    const rotationVelocity = useRef(0.002); 
    
    // Hand Control State
    const wasDetected = useRef(false); 
    const grabOffset = useRef(0);      
    
    // Smooth Input State (for Parallax)
    const currentInput = useRef({ x: 0, y: 0 }); 

    useEffect(() => {
        const canvas = gl.domElement;
        canvas.style.touchAction = 'none';

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            zoomTarget.current += e.deltaY * 0.02;
            zoomTarget.current = THREE.MathUtils.clamp(zoomTarget.current, 12, 55);
        };

        const onPointerDown = (e: PointerEvent) => {
            if (e.isPrimary && e.button === 0) { 
                isDragging.current = true;
                lastPointerX.current = e.clientX;
                canvas.setPointerCapture(e.pointerId);
                rotationVelocity.current = 0; 
            }
        };

        const onPointerUp = (e: PointerEvent) => {
            if (e.isPrimary) {
                isDragging.current = false;
                canvas.releasePointerCapture(e.pointerId);
            }
        };

        const onPointerMove = (e: PointerEvent) => {
            if (e.isPrimary && isDragging.current && groupRef.current && lastTouchDistance.current === null) {
                const deltaX = e.clientX - lastPointerX.current;
                lastPointerX.current = e.clientX;
                const rotationAmount = deltaX * 0.005;
                groupRef.current.rotation.y += rotationAmount;
                rotationVelocity.current = rotationAmount;
            }
        };

        const onTouchStart = (e: TouchEvent) => {
            if (e.touches.length === 2) {
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                lastTouchDistance.current = Math.sqrt(dx * dx + dy * dy);
            }
        };

        const onTouchMove = (e: TouchEvent) => {
            if (e.touches.length === 2) {
                if (e.cancelable) e.preventDefault(); 

                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const distance = Math.sqrt(dx * dx + dy * dy);

                if (lastTouchDistance.current !== null) {
                    const diff = lastTouchDistance.current - distance;
                    const sensitivity = 0.15; 
                    zoomTarget.current += diff * sensitivity;
                    zoomTarget.current = THREE.MathUtils.clamp(zoomTarget.current, 12, 55);
                }
                
                lastTouchDistance.current = distance;
            }
        };

        const onTouchEnd = () => {
            lastTouchDistance.current = null;
        };

        canvas.addEventListener('wheel', onWheel, { passive: false });
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerleave', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        
        canvas.addEventListener('touchstart', onTouchStart, { passive: false });
        canvas.addEventListener('touchmove', onTouchMove, { passive: false });
        canvas.addEventListener('touchend', onTouchEnd);
        canvas.addEventListener('touchcancel', onTouchEnd);

        return () => {
            canvas.removeEventListener('wheel', onWheel);
            canvas.removeEventListener('pointerdown', onPointerDown);
            canvas.removeEventListener('pointerup', onPointerUp);
            canvas.removeEventListener('pointermove', onPointerMove);
            canvas.removeEventListener('pointerleave', onPointerUp);
            canvas.removeEventListener('pointercancel', onPointerUp);
            
            canvas.removeEventListener('touchstart', onTouchStart);
            canvas.removeEventListener('touchmove', onTouchMove);
            canvas.removeEventListener('touchend', onTouchEnd);
            canvas.removeEventListener('touchcancel', onTouchEnd);
        };
    }, [gl, groupRef]);

    useFrame((state, delta) => {
        const safeDelta = Math.min(delta, 0.1);

        // Apply Parallax Multiplier HERE for camera movement, keeping inputRef CLEAN for raycasting
        const targetX = inputRef.current.x * 1.2;
        const targetY = inputRef.current.y;
        const isHandDetected = !!inputRef.current.isDetected;
        const handSize = inputRef.current.handSize || 0;
        
        const inputSmoothing = 4.0 * safeDelta;
        currentInput.current.x = THREE.MathUtils.lerp(currentInput.current.x, targetX, inputSmoothing);
        currentInput.current.y = THREE.MathUtils.lerp(currentInput.current.y, targetY, inputSmoothing);

        // Camera Logic
        let targetZ = zoomTarget.current;
        
        if (isHandDetected && handSize > 0) {
            const zoomMin = 15;
            const zoomMax = 55;
            const normalizedSize = THREE.MathUtils.clamp((handSize - 0.05) / 0.20, 0, 1);
            const handTargetZ = THREE.MathUtils.lerp(zoomMax, zoomMin, normalizedSize);
            targetZ = handTargetZ;
            zoomTarget.current = THREE.MathUtils.lerp(zoomTarget.current, handTargetZ, 0.05);
        }

        const camX = currentInput.current.x * 4; 
        const camY = currentInput.current.y * 2; 
        const camZ = targetZ + Math.abs(currentInput.current.x) * 2; 
        
        camera.position.lerp(vec.set(camX, camY, camZ), 4.0 * safeDelta); 
        camera.lookAt(0, 0, 0);

        // Rotation Physics
        if (groupRef.current) {
            
            // Only rotate via hand grab if gesture is NOT pointing (pointing is for selection)
            if (isHandDetected && inputRef.current.gesture !== 'POINT' && inputRef.current.gesture !== 'PINCH') {
                const HAND_ROTATION_FACTOR = Math.PI * 1.2; 
                const targetHandRotation = currentInput.current.x * HAND_ROTATION_FACTOR;

                if (!wasDetected.current) {
                    grabOffset.current = groupRef.current.rotation.y - targetHandRotation;
                    rotationVelocity.current = 0;
                }

                const targetAngle = targetHandRotation + grabOffset.current;
                const smoothFactor = 6.0 * safeDelta;
                
                const prevRot = groupRef.current.rotation.y;
                groupRef.current.rotation.y = THREE.MathUtils.lerp(prevRot, targetAngle, smoothFactor);
                
                rotationVelocity.current = (groupRef.current.rotation.y - prevRot);

                wasDetected.current = true;

            } else {
                if (wasDetected.current) {
                    if (Math.abs(rotationVelocity.current) < 0.0001) {
                        rotationVelocity.current = 0.002; 
                    }
                    wasDetected.current = false;
                }

                if (!isDragging.current) {
                    groupRef.current.rotation.y += rotationVelocity.current;
                    const baseSpeed = 0.002;
                    rotationVelocity.current = THREE.MathUtils.lerp(rotationVelocity.current, baseSpeed, safeDelta * 0.5);
                }
            }
        }
    });
    
    return null;
};

const SceneContent: React.FC<ExperienceProps> = ({ mixFactor, colors, inputRef, userImages, signatureText }) => {
  const groupRef = useRef<THREE.Group>(null);
  const ringStateRef = useRef({ isHovering: false }); // Shared state for Ring visual
  
  const photoCount = (userImages && userImages.length > 0) ? userImages.length : 10;

  return (
    <>
      <SceneController inputRef={inputRef} groupRef={groupRef} />
      
      {/* Interaction Ring */}
      <InteractionRing inputRef={inputRef} ringStateRef={ringStateRef} />
      
      <ambientLight intensity={0.4} />
      <spotLight position={[20, 20, 20]} angle={0.4} penumbra={1} intensity={2.0} color="#fff5d0" castShadow />
      <pointLight position={[-10, 5, -10]} intensity={1.2} color="#00ff00" />
      <pointLight position={[10, -5, 10]} intensity={1.2} color="#ff0000" />
      <pointLight position={[0, 10, 10]} intensity={0.5} color="#ffffff" />
      
      <Environment 
        files='public/hdri/potsdamer_platz_1k.hdr'
        background={false} 
      />
      <Sparkles color="#FFD700" size={3} count={200} scale={30} opacity={0.6} />

      <Snow mixFactor={mixFactor} />

      <group ref={groupRef} position={[0, 0, 0]}>
        <TopStar mixFactor={mixFactor} />
        <Foliage mixFactor={mixFactor} colors={colors} />
        <SpiralLights mixFactor={mixFactor} />
        
        <Santa mixFactor={mixFactor} phaseOffset={0} yOffset={0} speed={1} radiusScale={1} />
        <Santa mixFactor={mixFactor} phaseOffset={Math.PI} yOffset={4} speed={1.2} radiusScale={0.8} />
        
        <Ornaments 
            mixFactor={mixFactor} 
            type="BALL" 
            count={60} 
            scale={0.5}
            colors={BALL_COLORS} 
        />
        <Ornaments 
            mixFactor={mixFactor} 
            type="BOX" 
            count={30} 
            scale={0.6}
            colors={BOX_COLORS} 
        />
        <Ornaments 
            mixFactor={mixFactor} 
            type="STAR" 
            count={25} 
            scale={0.5}
            colors={STAR_COLORS} 
        />
        <Ornaments 
            mixFactor={mixFactor} 
            type="CRYSTAL" 
            count={40} 
            scale={0.4}
            colors={CRYSTAL_COLORS} 
        />
        <Ornaments 
            mixFactor={mixFactor} 
            type="CANDY" 
            count={40} 
            scale={0.8}
            colors={CANDY_COLORS} 
        />
        <Ornaments 
            mixFactor={mixFactor} 
            type="PHOTO" 
            count={photoCount} 
            userImages={userImages}
            signatureText={signatureText}
            inputRef={inputRef}
            // Pass the Ring State ref so Ornaments can signal the Ring to change color
            ringStateRef={ringStateRef}
        />
      </group>

      <EffectComposer enableNormalPass={false} multisampling={0}>
        <Bloom 
            luminanceThreshold={0.9} 
            mipmapBlur 
            intensity={1.2} 
            radius={0.6}
        />
        <Vignette eskil={false} offset={0.1} darkness={1.1} />
      </EffectComposer>
    </>
  );
};

const Experience: React.FC<ExperienceProps> = (props) => {
  return (
    <Canvas
      dpr={[1, 1.25]} 
      // FIX: Decreased near plane to 0.1 to prevent zoomed photos from being clipped
      camera={{ position: [0, 0, 32], fov: 45, near: 0.1, far: 100 }}
      gl={{ antialias: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}
      shadows
      style={{ touchAction: 'none' }}
    >
      <SceneContent {...props} />
    </Canvas>
  );
};

export default Experience;
