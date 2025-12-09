
import React, { useMemo, useRef, useLayoutEffect, useState } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { lerp, randomVector3 } from '../utils/math';
import { GestureType } from '../types';

interface OrnamentData {
  chaosPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  rotation: THREE.Euler;
  color: THREE.Color;
  targetScale: THREE.Vector3;
  chaosScale: THREE.Vector3;
  chaosTilt: number;
}

interface OrnamentsProps {
  mixFactor: number;
  type: 'BALL' | 'BOX' | 'STAR' | 'CANDY' | 'CRYSTAL' | 'PHOTO';
  count: number;
  colors?: string[];
  scale?: number;
  userImages?: string[];
  signatureText?: string;
  inputRef?: React.MutableRefObject<{ x: number, y: number, gesture: GestureType, isDetected: boolean }>;
  ringStateRef?: React.MutableRefObject<{ isHovering: boolean }>;
}

// --- Procedural Geometry Generators ---

const createCandyCaneGeometry = () => {
    const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -1.0, 0),
        new THREE.Vector3(0, 0.5, 0),
        new THREE.Vector3(0.1, 0.8, 0),
        new THREE.Vector3(0.4, 0.9, 0),
        new THREE.Vector3(0.6, 0.6, 0) 
    ]);
    const geometry = new THREE.TubeGeometry(path, 32, 0.12, 8, false);
    geometry.center(); 
    return geometry;
};

const createStarGeometry = (points: number, outerRadius: number, innerRadius: number, depth: number) => {
    const shape = new THREE.Shape();
    const step = (Math.PI * 2) / (points * 2);
    shape.moveTo(0, outerRadius);
    for(let i = 0; i < points * 2; i++) {
        const radius = (i % 2 === 0) ? outerRadius : innerRadius;
        const angle = i * step;
        shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: depth,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.05,
        bevelSegments: 2
    });
    geometry.center();
    return geometry;
};

const generateCandyStripeTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#cc0000'; 
    for (let i = -128; i < 256; i += 42) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 20, 0);
        ctx.lineTo(i + 20 + 128, 128);
        ctx.lineTo(i + 128, 128);
        ctx.closePath();
        ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1); 
    return tex;
}

const generateSignatureTexture = (text: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!text) return new THREE.CanvasTexture(canvas);
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "bold 60px 'Monsieur La Doulaise', cursive";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

// --- Interaction State Shared Ref ---
interface InteractionState {
    hoveredIndex: number;
    zoomedIndex: number;
}

// --- Base Mesh Component for Photos ---
const PhotoFrameMesh: React.FC<{
    item: OrnamentData;
    index: number;
    mixFactor: number;
    texture: THREE.Texture;
    signatureTexture?: THREE.Texture | null;
    interactionRef: React.MutableRefObject<InteractionState>;
}> = ({ item, index, mixFactor, texture, signatureTexture, interactionRef }) => {
    const groupRef = useRef<THREE.Group>(null);
    const innerRef = useRef<THREE.Group>(null);
    
    // Mesh Refs for RenderOrder
    const meshFrame = useRef<THREE.Mesh>(null);
    const meshPhoto = useRef<THREE.Mesh>(null);
    const meshText = useRef<THREE.Mesh>(null);

    const photoMatRef = useRef<THREE.MeshStandardMaterial>(null);
    const frameMatRef = useRef<THREE.MeshStandardMaterial>(null);
    
    const currentMixRef = useRef(1);
    const zoomProgressRef = useRef(0);
    
    const vecPos = useMemo(() => new THREE.Vector3(), []);
    const vecScale = useMemo(() => new THREE.Vector3(), []);
    const targetQuat = useMemo(() => new THREE.Quaternion(), []);
    const parentQuat = useMemo(() => new THREE.Quaternion(), []);
    
    const { camera } = useThree();

    const { frameArgs, photoArgs, photoPos, textPos, textArgs } = useMemo(() => {
        const img = texture.image as any;
        const width = img?.width || 1;
        const height = img?.height || 1;
        const aspect = width / height;
        const maxSize = 0.85;
        let pw, ph;
        if (aspect >= 1) {
            pw = maxSize;
            ph = maxSize / aspect;
        } else {
            ph = maxSize;
            pw = maxSize * aspect;
        }
        const mSide = 0.08;
        const mTop = 0.08;
        const mBottom = 0.20;
        const fw = pw + mSide * 2;
        const fh = ph + mTop + mBottom;
        const py = (fh / 2) - mTop - (ph / 2);
        const ty = -(fh / 2) + (mBottom / 2);
        return {
            frameArgs: [fw, fh, 0.05] as [number, number, number],
            photoArgs: [pw, ph] as [number, number],
            photoPos: [0, py, 0.03] as [number, number, number],
            textPos: [0, ty, 0.03] as [number, number, number],
            textArgs: [fw, mBottom] as [number, number]
        };
    }, [texture]);

    useFrame((state, delta) => {
        if (!groupRef.current || !innerRef.current) return;
        const speed = 2.0 * delta;
        
        // 1. Check State
        const isZoomed = interactionRef.current.zoomedIndex === index;
        const isHovered = interactionRef.current.hoveredIndex === index; 

        // 2. Smoothly interpolate zoom progress
        const targetZoom = isZoomed ? 1 : 0;
        zoomProgressRef.current = THREE.MathUtils.lerp(
            zoomProgressRef.current, 
            targetZoom, 
            delta * 12
        );
        const zoomT = zoomProgressRef.current;

        // 3. Tree Animation State
        currentMixRef.current = lerp(currentMixRef.current, mixFactor, speed);
        const t = currentMixRef.current;
        const allowInteraction = t < 0.3; // Only interactive when dispersed
        
        // 4. Calculate Base Transform (On Tree)
        vecPos.lerpVectors(item.chaosPos, item.targetPos, t);
        vecScale.lerpVectors(item.chaosScale, item.targetScale, t);
        
        const { width, height } = state.viewport;
        const isSmallScreen = width < 22; 
        
        // Scale adjustment for screen size
        vecScale.multiplyScalar(isSmallScreen ? 0.6 : 1.0);
        
        // 5. Apply Interactions
        
        // ZOOM PHYSICS
        if (zoomT > 0.001) {
            // Target Position: Locked to Camera Front
            // Z = 2.0 units in front of camera (closer to avoid clipping and feel held)
            const dist = 2.0;
            const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
            const targetWorldPos = camera.position.clone().add(camDir.multiplyScalar(dist)); 
            
            // CRITICAL: Convert World Position to Local Position relative to the rotating Tree Parent
            if (groupRef.current.parent) {
                groupRef.current.parent.worldToLocal(targetWorldPos);
            }
            
            vecPos.lerp(targetWorldPos, zoomT);
            
            // Target Rotation: Face Camera Plane
            if (groupRef.current.parent) {
                groupRef.current.parent.getWorldQuaternion(parentQuat);
                targetQuat.copy(parentQuat).invert().multiply(camera.quaternion);
            } else {
                targetQuat.copy(camera.quaternion);
            }
            
            groupRef.current.quaternion.slerp(targetQuat, zoomT);
            
            // Target Scale: 
            const vH = 2 * dist * Math.tan((camera as THREE.PerspectiveCamera).fov * Math.PI / 360);
            const targetHeight = vH * 0.75; // 75% of screen height
            const scaleFactor = targetHeight / frameArgs[1];
            
            const targetZoomScale = new THREE.Vector3(scaleFactor, scaleFactor, scaleFactor); 
            vecScale.lerp(targetZoomScale, zoomT);
            
            // Remove inner tilt
            innerRef.current.rotation.z = lerp(innerRef.current.rotation.z, 0, delta * 15);

        } else {
            // NORMAL PHYSICS (Sticking to Tree)
            
            if (t > 0.8) {
                 groupRef.current.position.copy(vecPos);
                 groupRef.current.lookAt(0, groupRef.current.position.y, 0); 
                 groupRef.current.rotateY(Math.PI); 
                 innerRef.current.rotation.z = lerp(innerRef.current.rotation.z, 0, speed);
            } else {
                 groupRef.current.position.copy(vecPos);
                 groupRef.current.lookAt(state.camera.position);
                 innerRef.current.rotation.z = lerp(innerRef.current.rotation.z, item.chaosTilt, speed);
            }
            
            // Apply Hover Pop-out if NOT zooming AND interaction allowed
            if (allowInteraction && isHovered && interactionRef.current.zoomedIndex === -1) {
                const hoverScale = 1.35; // Significant pop
                vecScale.multiplyScalar(lerp(1, hoverScale, 0.2)); 
                
                // Pull slightly towards camera
                const pullDir = camera.position.clone().sub(vecPos).normalize();
                vecPos.add(pullDir.multiplyScalar(0.5));
            }
        }
        
        groupRef.current.position.copy(vecPos);
        groupRef.current.scale.copy(vecScale);

        // 6. Render Order & Material Effects
        
        // FORCE RENDER ORDER ON TOP when zooming
        // We set it on the specific meshes, not just group
        const isZoomedHigh = zoomT > 0.1;
        const renderOrder = isZoomedHigh ? 9999 : 0;
        
        if (meshFrame.current) meshFrame.current.renderOrder = renderOrder;
        if (meshPhoto.current) meshPhoto.current.renderOrder = renderOrder;
        if (meshText.current) meshText.current.renderOrder = renderOrder;

        if (photoMatRef.current && frameMatRef.current) {
             const zoomGlow = zoomT * 0.8;
             photoMatRef.current.emissiveIntensity = 0.25 + zoomGlow;
             
             // Disable Depth Test & Write when heavily zoomed to ensure no clipping with snow/foliage
             const disableDepth = zoomT > 0.2;
             
             photoMatRef.current.depthTest = !disableDepth;
             photoMatRef.current.depthWrite = !disableDepth;
             frameMatRef.current.depthTest = !disableDepth;
             frameMatRef.current.depthWrite = !disableDepth;
             
             if (isZoomed) {
                 frameMatRef.current.color.setHex(0xffffff);
                 frameMatRef.current.emissiveIntensity = 0.8;
             } else if (allowInteraction && isHovered) {
                 frameMatRef.current.color.setHex(0x00FFFF); // Cyan Highlight
                 frameMatRef.current.emissive.setHex(0x00FFFF);
                 frameMatRef.current.emissiveIntensity = 0.5; 
             } else {
                 frameMatRef.current.color.setHex(0xffffff);
                 frameMatRef.current.emissive.setHex(0xffffff);
                 frameMatRef.current.emissiveIntensity = 0.3;
             }
        }
    });

    const handlePointerOver = (e: any) => {
        // Only allow hover logic if in Dispersed mode
        if (currentMixRef.current < 0.3) {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
            if (interactionRef.current.zoomedIndex === -1) {
                interactionRef.current.hoveredIndex = index;
            }
        }
    };

    const handlePointerOut = (e: any) => {
        document.body.style.cursor = 'auto';
        if (interactionRef.current.hoveredIndex === index) {
            interactionRef.current.hoveredIndex = -1;
        }
    };

    // Click serves as a fallback for mouse users
    const handleClick = (e: any) => {
        if (currentMixRef.current < 0.3) {
            e.stopPropagation();
            if (interactionRef.current.zoomedIndex === index) {
                interactionRef.current.zoomedIndex = -1;
            } else {
                interactionRef.current.zoomedIndex = index;
            }
        }
    };

    return (
        <group ref={groupRef}>
            <group ref={innerRef} onClick={handleClick} onPointerOver={handlePointerOver} onPointerOut={handlePointerOut}>
                <mesh ref={meshFrame}> 
                    <boxGeometry args={frameArgs} />
                    <meshStandardMaterial 
                        ref={frameMatRef}
                        color="#ffffff" 
                        roughness={0.8}
                        metalness={0.1}
                        emissive="#ffffff"
                        emissiveIntensity={0.3}
                        toneMapped={false} 
                    />
                </mesh>
                <mesh ref={meshPhoto} position={photoPos}>
                    <planeGeometry args={photoArgs} />
                    <meshStandardMaterial 
                        ref={photoMatRef}
                        map={texture} 
                        emissiveMap={texture} 
                        roughness={0.4} 
                        metalness={0.0}
                        color="white"
                        emissive="white" 
                        emissiveIntensity={0.25}
                        toneMapped={false} 
                    />
                </mesh>
                {signatureTexture && (
                    <mesh ref={meshText} position={textPos}>
                        <planeGeometry args={textArgs} />
                        <meshBasicMaterial 
                            map={signatureTexture}
                            transparent={true}
                            opacity={0.85}
                            depthWrite={false} 
                            depthTest={true} 
                        />
                    </mesh>
                )}
            </group>
        </group>
    );
};

// --- Procedural Gift Box Component ---
const GiftBoxMesh: React.FC<{
    item: OrnamentData;
    mixFactor: number;
}> = ({ item, mixFactor }) => {
    const groupRef = useRef<THREE.Group>(null);
    const currentMixRef = useRef(1);
    
    const vecPos = useMemo(() => new THREE.Vector3(), []);
    const vecScale = useMemo(() => new THREE.Vector3(), []);
    
    const { ribbonColor, ribbonMaterial } = useMemo(() => {
        const c = item.color;
        const luminance = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
        let ribColorStr = "#FFD700"; 
        if (c.b > c.r + 0.2 && c.b > c.g + 0.2) ribColorStr = "#E0E0E0"; 
        else if (luminance > 0.6) ribColorStr = "#AA0000"; 

        return {
            ribbonColor: new THREE.Color(ribColorStr),
            ribbonMaterial: new THREE.MeshStandardMaterial({
                color: ribColorStr,
                roughness: 0.2,
                metalness: 0.8,
                emissive: ribColorStr,
                emissiveIntensity: 0.2
            })
        }
    }, [item.color]);

    useFrame((state, delta) => {
        if (!groupRef.current) return;
        const speed = 2.0 * delta;
        currentMixRef.current = lerp(currentMixRef.current, mixFactor, speed);
        const t = currentMixRef.current;
        
        vecPos.lerpVectors(item.chaosPos, item.targetPos, t);
        groupRef.current.position.copy(vecPos);
        vecScale.lerpVectors(item.chaosScale, item.targetScale, t);
        groupRef.current.scale.copy(vecScale);
        groupRef.current.rotation.copy(item.rotation);
        
        if (t < 0.5) {
             groupRef.current.rotation.x += delta * 0.5;
             groupRef.current.rotation.y += delta * 0.5;
        }
    });

    return (
        <group ref={groupRef}>
            <mesh castShadow receiveShadow>
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial color={item.color} roughness={0.4} metalness={0.1} />
            </mesh>
            <mesh scale={[0.2, 1.01, 1.01]} material={ribbonMaterial}><boxGeometry args={[1, 1, 1]} /></mesh>
            <mesh scale={[1.01, 1.01, 0.2]} material={ribbonMaterial}><boxGeometry args={[1, 1, 1]} /></mesh>
            <mesh position={[0, 0.5, 0]} rotation={[0, Math.PI / 4, 0]} material={ribbonMaterial} scale={[0.35, 0.35, 0.35]}>
                 <torusKnotGeometry args={[0.6, 0.15, 64, 8, 2, 3]} />
            </mesh>
        </group>
    );
};

const generateCardTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0,0, 256, 320);
        // Draw a simple card design
        ctx.strokeStyle = '#d4af37';
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, 236, 300);
        ctx.fillStyle = '#d4af37';
        ctx.font = '30px serif';
        ctx.textAlign = 'center';
        ctx.fillText("Merry", 128, 140);
        ctx.fillText("Christmas", 128, 180);
    }
    return new THREE.CanvasTexture(canvas);
}

const UserPhotoOrnament: React.FC<{
    item: OrnamentData;
    index: number;
    mixFactor: number;
    url: string;
    signatureTexture?: THREE.Texture | null;
    interactionRef: React.MutableRefObject<InteractionState>;
}> = ({ item, index, mixFactor, url, signatureTexture, interactionRef }) => {
    const texture = useLoader(THREE.TextureLoader, url);
    return <PhotoFrameMesh item={item} index={index} mixFactor={mixFactor} texture={texture} signatureTexture={signatureTexture} interactionRef={interactionRef} />;
};

const SuspensePhotoOrnament = (props: any) => {
     return (
        <React.Suspense fallback={
             <group position={props.item.targetPos}>
                <mesh scale={props.item.targetScale}>
                    <boxGeometry args={[1, 1.2, 0.05]} />
                    <meshStandardMaterial color="#222" />
                </mesh>
             </group>
        }>
            <UserPhotoOrnament {...props} />
        </React.Suspense>
    )
}

const getTypeOffsetIndex = (type: string) => {
    switch(type) {
        case 'BALL': return 0;
        case 'BOX': return 1;
        case 'STAR': return 2;
        case 'CANDY': return 3;
        case 'CRYSTAL': return 4;
        case 'PHOTO': return 5;
        default: return 0;
    }
}

const Ornaments: React.FC<OrnamentsProps> = ({ mixFactor, type, count, colors, scale = 1, userImages = [], signatureText, inputRef, ringStateRef }) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const currentMixRef = useRef(1);
  const groupRef = useRef<THREE.Group>(null);
  const { camera } = useThree();

  // Interaction State for PHOTOS
  const interactionRef = useRef<InteractionState>({ hoveredIndex: -1, zoomedIndex: -1 });
  const vecA = useMemo(() => new THREE.Vector3(), []); 

  const candyTexture = useMemo(() => {
      if (type === 'CANDY') return generateCandyStripeTexture();
      return null;
  }, [type]);

  const signatureTexture = useMemo(() => {
      if (type === 'PHOTO' && signatureText) return generateSignatureTexture(signatureText);
      return null;
  }, [type, signatureText]);

  const geometry = useMemo(() => {
      switch(type) {
          case 'CANDY': return createCandyCaneGeometry();
          case 'CRYSTAL': return createStarGeometry(6, 1.0, 0.3, 0.1); 
          case 'STAR': return createStarGeometry(5, 1.0, 0.5, 0.2);
          case 'BALL': return new THREE.SphereGeometry(1, 16, 16);
          case 'BOX': default: return new THREE.BoxGeometry(1, 1, 1);
      }
  }, [type]);

  const data = useMemo(() => {
    const items: OrnamentData[] = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5)); 
    const treeHeight = 18;
    const treeRadiusBase = 7.5;
    const apexY = 9; 
    const typeIndex = getTypeOffsetIndex(type);
    const angleOffset = typeIndex * (Math.PI * 2 / 6); 

    for (let i = 0; i < count; i++) {
      const progress = Math.sqrt((i + 1) / count) * 0.9; 
      const r = progress * treeRadiusBase;
      const y = apexY - progress * treeHeight;
      const theta = i * goldenAngle + angleOffset;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      
      const tPos = new THREE.Vector3(x, y, z);
      const pushOut = (type === 'STAR' || type === 'PHOTO') ? 1.15 : 1.08;
      tPos.multiplyScalar(pushOut);

      let cPos: THREE.Vector3;
      let chaosTilt = 0;
      if (type === 'PHOTO') {
          // Increase Chaos Radius to 22 so photos are visible outside foliage
          const chaosRadius = 22; 
          const chaosHeightRange = 14;
          const chaosY = ((i / count) - 0.5) * chaosHeightRange;
          const chaosTheta = i * goldenAngle;
          cPos = new THREE.Vector3(chaosRadius * Math.cos(chaosTheta), chaosY, chaosRadius * Math.sin(chaosTheta));
          chaosTilt = ((i % 5) - 2) * 0.15; 
      } else {
          cPos = randomVector3(25);
      }

      const colorHex = colors ? colors[Math.floor(Math.random() * colors.length)] : '#ffffff';
      const baseScaleVec = new THREE.Vector3(1, 1, 1);
      const randScale = Math.random() * 0.4 + 0.8;
      
      if (type === 'CANDY') baseScaleVec.setScalar(0.7); 
      else if (type === 'CRYSTAL') baseScaleVec.setScalar(0.6); 
      else if (type === 'STAR') baseScaleVec.setScalar(0.7);
      else if (type === 'BOX') baseScaleVec.set(1.0 + Math.random() * 0.3, 0.7 + Math.random() * 0.4, 1.0 + Math.random() * 0.3);

      const targetScale = baseScaleVec.clone().multiplyScalar(scale * randScale);
      let chaosScale = targetScale.clone();
      if (type === 'PHOTO') {
          const photoScale = 3.5 + Math.random() * 1.5;
          chaosScale.multiplyScalar(photoScale);
      }

      items.push({
        chaosPos: cPos,
        targetPos: tPos,
        rotation: new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, 0),
        color: new THREE.Color(colorHex),
        targetScale: targetScale,
        chaosScale: chaosScale,
        chaosTilt: chaosTilt
      });
    }
    return items;
  }, [count, type, colors, scale]);

  const fallbackTextures = useMemo(() => {
      if (type !== 'PHOTO') return [];
      return [generateCardTexture(), generateCardTexture(), generateCardTexture()];
  }, [type]);

  useLayoutEffect(() => {
     if (!meshRef.current || type === 'PHOTO' || type === 'BOX') return;
     data.forEach((item, i) => {
         const color = type === 'CANDY' ? new THREE.Color('#ffffff') : item.color;
         meshRef.current!.setColorAt(i, color);
         dummy.position.copy(item.targetPos);
         dummy.scale.copy(item.targetScale);
         dummy.rotation.copy(item.rotation);
         dummy.updateMatrix();
         meshRef.current!.setMatrixAt(i, dummy.matrix);
     });
     if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
     meshRef.current.instanceMatrix.needsUpdate = true;
  }, [data, type, dummy]);

  useFrame((state, delta) => {
    // Shared lerp logic
    const speed = 2.0 * delta;
    currentMixRef.current = lerp(currentMixRef.current, mixFactor, speed);
    const t = currentMixRef.current;
    
    // Auto-close zoomed photo if tree starts forming
    if (t > 0.3 && interactionRef.current.zoomedIndex !== -1) {
        interactionRef.current.zoomedIndex = -1;
    }

    // --- PHOTO INTERACTION LOGIC (Hand Gesture) ---
    if (type === 'PHOTO' && inputRef && groupRef.current) {
        const { x: handX, y: handY, gesture, isDetected } = inputRef.current;
        const allowInteraction = t < 0.3; // Only interactive when dispersed
        
        let foundHover = false;
        let targetHoverIndex = -1;

        if (allowInteraction && isDetected) {
            const isPinching = gesture === 'PINCH';
            
            // LOGIC: Hold to View.
            // If Pinching:
            //   - If something already zoomed: keep it.
            //   - If nothing zoomed: find closest hover and zoom it.
            // If NOT Pinching:
            //   - Release zoom.

            if (isPinching) {
                // We are holding a pinch
                if (interactionRef.current.zoomedIndex !== -1) {
                    // Lock onto currently zoomed item (ignore other hovers)
                    targetHoverIndex = interactionRef.current.zoomedIndex;
                } else {
                    // Try to pick up a photo
                    const worldMatrix = groupRef.current.matrixWorld;
                    let minD = Infinity;
                    let bestIdx = -1;

                    data.forEach((item, i) => {
                        vecA.lerpVectors(item.chaosPos, item.targetPos, t);
                        vecA.applyMatrix4(worldMatrix);
                        vecA.project(camera);
                        
                        const dist = Math.hypot(vecA.x - handX, vecA.y - handY);
                        
                        // 0.25 is normalized distance threshold
                        if (dist < 0.25 && dist < minD) {
                            minD = dist;
                            bestIdx = i;
                        }
                    });

                    if (bestIdx !== -1) {
                        interactionRef.current.zoomedIndex = bestIdx;
                        targetHoverIndex = bestIdx;
                    }
                }
            } else {
                // Hand released -> Close photo
                interactionRef.current.zoomedIndex = -1;
                
                // Still calculate hover for visual feedback (cyan outline)
                const worldMatrix = groupRef.current.matrixWorld;
                let minD = Infinity;
                let bestIdx = -1;
                data.forEach((item, i) => {
                    vecA.lerpVectors(item.chaosPos, item.targetPos, t);
                    vecA.applyMatrix4(worldMatrix);
                    vecA.project(camera);
                    const dist = Math.hypot(vecA.x - handX, vecA.y - handY);
                    if (dist < 0.25 && dist < minD) {
                        minD = dist;
                        bestIdx = i;
                    }
                });
                targetHoverIndex = bestIdx;
            }
        } else {
            // No hand detected
            interactionRef.current.zoomedIndex = -1;
        }
        
        // Update Shared States
        if (targetHoverIndex !== -1) {
            foundHover = true;
            interactionRef.current.hoveredIndex = targetHoverIndex;
        } else {
            interactionRef.current.hoveredIndex = -1;
        }
        
        if (ringStateRef) {
            ringStateRef.current.isHovering = foundHover;
        }
    }

    if (!meshRef.current || type === 'PHOTO' || type === 'BOX') return;
    
    // Instanced Mesh Update Logic
    const currentPos = new THREE.Vector3();
    const currentScale = new THREE.Vector3();

    data.forEach((item, i) => {
      currentPos.lerpVectors(item.chaosPos, item.targetPos, t);
      dummy.position.copy(currentPos);
      
      if (type === 'STAR' && t > 0.8) {
         dummy.lookAt(0, currentPos.y, 0); 
         dummy.rotateZ(Math.PI / 2); 
      } else if (type === 'CRYSTAL' && t > 0.8) {
         dummy.lookAt(0, currentPos.y, 0); 
      } else {
         dummy.rotation.copy(item.rotation);
         if (t < 0.5) {
             dummy.rotation.x += delta * 0.5;
             dummy.rotation.y += delta * 0.5;
         }
      }
      currentScale.lerpVectors(item.chaosScale, item.targetScale, t);
      dummy.scale.copy(currentScale); 
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  if (type === 'PHOTO') {
      return (
          <group ref={groupRef}>
              {data.map((item, i) => {
                  let imgSrc: string | undefined = undefined;
                  if (userImages && userImages.length > 0) {
                      if (i < userImages.length) imgSrc = userImages[i];
                  } 
                  const fallback = fallbackTextures[i % fallbackTextures.length];
                  if (imgSrc) {
                      return <SuspensePhotoOrnament key={i} index={i} item={item} mixFactor={mixFactor} url={imgSrc} signatureTexture={signatureTexture} interactionRef={interactionRef} />;
                  } else {
                      return <PhotoFrameMesh key={i} index={i} item={item} mixFactor={mixFactor} texture={fallback} signatureTexture={signatureTexture} interactionRef={interactionRef} />;
                  }
              })}
          </group>
      )
  }

  if (type === 'BOX') {
      return (
          <group>
              {data.map((item, i) => <GiftBoxMesh key={i} item={item} mixFactor={mixFactor} />)}
          </group>
      )
  }

  return (
    <instancedMesh ref={meshRef} args={[geometry, undefined, count]}>
      <meshStandardMaterial 
        map={candyTexture}
        roughness={type === 'CANDY' ? 0.2 : 0.15} 
        metalness={type === 'CRYSTAL' ? 0.9 : 0.5} 
        emissive={type === 'CRYSTAL' ? "#112244" : "#000000"}
        emissiveIntensity={0.2}
      />
    </instancedMesh>
  );
};

export default Ornaments;
