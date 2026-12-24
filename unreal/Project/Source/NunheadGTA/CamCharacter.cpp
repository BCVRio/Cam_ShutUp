#include "CamCharacter.h"
#include "NunheadGTA.h"
#include "Football.h"
#include "BotPlayer.h"
#include "NunheadGameMode.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "InputActionValue.h"
#include "GameFramework/Controller.h"
#include "GameFramework/PlayerController.h"
#include "Engine/LocalPlayer.h"
#include "GameFramework/SpringArmComponent.h"
#include "Camera/CameraComponent.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "Animation/AnimSingleNodeInstance.h"
#include "Sound/SoundBase.h"
#include "Kismet/GameplayStatics.h"
#include "EngineUtils.h"

ACamCharacter::ACamCharacter()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(30.f, 72.f);
	bUseControllerRotationYaw = false; bUseControllerRotationPitch = false; bUseControllerRotationRoll = false;
	UCharacterMovementComponent* Mv = GetCharacterMovement();
	Mv->bOrientRotationToMovement = true; Mv->RotationRate = FRotator(0, 720.f, 0);
	Mv->MaxWalkSpeed = WalkSpeed; Mv->JumpZVelocity = 520.f; Mv->AirControl = 0.4f; Mv->BrakingDecelerationWalking = 1800.f; Mv->GravityScale = 1.4f;
	Boom = CreateDefaultSubobject<USpringArmComponent>(TEXT("Boom")); Boom->SetupAttachment(RootComponent);
	Boom->TargetArmLength = 420.f; Boom->bUsePawnControlRotation = true; Boom->SocketOffset = FVector(0, 40.f, 70.f); Boom->bEnableCameraLag = true; Boom->CameraLagSpeed = 12.f;
	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera")); Camera->SetupAttachment(Boom, USpringArmComponent::SocketName); Camera->bUsePawnControlRotation = false; Camera->FieldOfView = 70.f;
	GetMesh()->SetRelativeLocation(FVector(0, 0, -72.f)); GetMesh()->SetRelativeRotation(FRotator(0, -90.f, 0));
}

void ACamCharacter::BeginPlay()
{
	Super::BeginPlay();
	BaseArm = Boom->TargetArmLength;
	// Cam's own model and clips, when the import has put them in place
	if (USkeletalMesh* SM = LoadObject<USkeletalMesh>(nullptr, *CamMeshPath))
	{
		GetMesh()->SetSkeletalMesh(SM);
		const float MeshH = SM->GetBounds().BoxExtent.Z * 2.f; if (MeshH > 0.01f) GetMesh()->SetRelativeScale3D(FVector(144.f / MeshH));   // Cam is 1.44 m; the glTF skeletal import lands at 1/100 scale
		UE_LOG(LogNunhead, Log, TEXT("Cam mesh %s: imported height %.2f, scale %.1f"), *SM->GetName(), MeshH, MeshH > 0.01f ? 144.f / MeshH : 1.f);
		GetMesh()->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		IdleAnim = LoadObject<UAnimSequence>(nullptr, *IdleAnimPath); RunAnim = LoadObject<UAnimSequence>(nullptr, *RunAnimPath); JumpAnim = LoadObject<UAnimSequence>(nullptr, *JumpAnimPath);
		MoveBlend = LoadObject<UBlendSpace>(nullptr, *MoveBlendPath);
		if (MoveBlend) BackToMoveBlend(); else PlayClip(IdleAnim, true);
		UE_LOG(LogNunhead, Log, TEXT("Cam: mesh %s, blend space %s"), *SM->GetName(), MoveBlend ? TEXT("on") : TEXT("missing (clips switch)"));
	}
	else UE_LOG(LogNunhead, Warning, TEXT("Cam mesh not found at %s (capsule only)"), *CamMeshPath);
	CheerSound = LoadObject<USoundBase>(nullptr, *CheerSoundPath);
	HeaderSound = LoadObject<USoundBase>(nullptr, *HeaderSoundPath);
}

void ACamCharacter::BecomePlayer2(ETeam InTeam)
{
	const bool bFirst = !bPlayer2;
	Team = InTeam; bPlayer2 = true;
	// player 2 wears the kit of the side they play for: the same models and clips as the bots
	const ABotPlayer* Bot = GetDefault<ABotPlayer>();
	const FString& Path = InTeam == ETeam::Home ? Bot->HomeMeshPath : Bot->AwayMeshPath;
	if (USkeletalMesh* SM = LoadObject<USkeletalMesh>(nullptr, *Path))
	{
		GetMesh()->SetSkeletalMesh(SM);
		const float MeshH = SM->GetBounds().BoxExtent.Z * 2.f; if (MeshH > 0.01f) GetMesh()->SetRelativeScale3D(FVector(140.f / MeshH));
		GetMesh()->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		IdleAnim = LoadObject<UAnimSequence>(nullptr, *(Path + TEXT("_Anim_idle"))); RunAnim = LoadObject<UAnimSequence>(nullptr, *(Path + TEXT("_Anim_run")));
		if (!RunAnim) RunAnim = LoadObject<UAnimSequence>(nullptr, *(Path + TEXT("_Anim_walk")));
		JumpAnim = nullptr; MoveBlend = nullptr; CurrentClip = nullptr; PlayClip(IdleAnim, true);
	}
	else UE_LOG(LogNunhead, Warning, TEXT("Player 2 mesh not found at %s"), *Path);
	if (bFirst)
	{
		// a marker over the head, so player 2 can be told from the bots in the same kit
		if (UStaticMesh* Cone = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cone")))
		{
			UStaticMeshComponent* M = NewObject<UStaticMeshComponent>(this, TEXT("P2Marker"));
			M->SetStaticMesh(Cone); M->SetCollisionEnabled(ECollisionEnabled::NoCollision); M->SetCastShadow(false);
			M->SetupAttachment(RootComponent); M->RegisterComponent();
			M->SetRelativeLocation(FVector(0, 0, 118.f)); M->SetRelativeRotation(FRotator(180.f, 0, 0)); M->SetRelativeScale3D(FVector(0.28f, 0.28f, 0.34f));
		}
	}
	UE_LOG(LogNunhead, Log, TEXT("Player 2 plays for the %s side"), InTeam == ETeam::Home ? TEXT("home") : TEXT("away"));
}

void ACamCharacter::PlayClip(UAnimSequence* Clip, bool bLoop)
{
	if (!Clip || Clip == CurrentClip) return;
	CurrentClip = Clip; GetMesh()->PlayAnimation(Clip, bLoop);
}

void ACamCharacter::BackToMoveBlend()
{
	if (!MoveBlend) return;
	CurrentClip = nullptr; GetMesh()->SetAnimation(MoveBlend); GetMesh()->Play(true);
}

// action slots in Actions[]
namespace EAct { enum { Move, Look, Jump, Sprint, Kick, Pass, Through, Lob, Finesse, Call, Camera, Venue, Difficulty, Player2, P2Move, P2Kick, P2Pass, P2Through, P2Lob, P2Sprint, Count }; }

void ACamCharacter::BuildInput()
{
	if (Mapping) return;
	static const TCHAR* Names[EAct::Count] = { TEXT("IA_Move"), TEXT("IA_Look"), TEXT("IA_Jump"), TEXT("IA_Sprint"), TEXT("IA_Kick"), TEXT("IA_Pass"), TEXT("IA_Through"), TEXT("IA_Lob"), TEXT("IA_Finesse"), TEXT("IA_CallBall"),
		TEXT("IA_Camera"), TEXT("IA_Venue"), TEXT("IA_Difficulty"), TEXT("IA_Player2"), TEXT("IA_P2Move"), TEXT("IA_P2Kick"), TEXT("IA_P2Pass"), TEXT("IA_P2Through"), TEXT("IA_P2Lob"), TEXT("IA_P2Sprint") };
	for (int32 i = 0; i < EAct::Count; i++) { UInputAction* A = NewObject<UInputAction>(this, Names[i]); A->ValueType = (i == EAct::Move || i == EAct::Look || i == EAct::P2Move) ? EInputActionValueType::Axis2D : EInputActionValueType::Boolean; Actions.Add(A); }
	Mapping = NewObject<UInputMappingContext>(this, TEXT("IMC_Cam"));
	auto Map = [&](int32 Act, FKey K, bool bNegate = false, bool bSwizzle = false, bool bNegateY = false) {
		FEnhancedActionKeyMapping& M = Mapping->MapKey(Actions[Act], K);
		if (bNegate) { UInputModifierNegate* N = NewObject<UInputModifierNegate>(this); M.Modifiers.Add(N); }
		if (bSwizzle) { M.Modifiers.Add(NewObject<UInputModifierSwizzleAxis>(this)); }
		if (bNegateY) { UInputModifierNegate* N = NewObject<UInputModifierNegate>(this); N->bX = false; N->bY = true; N->bZ = false; M.Modifiers.Add(N); }
	};
	Map(EAct::Move, EKeys::W, false, true); Map(EAct::Move, EKeys::S, true, true); Map(EAct::Move, EKeys::A, true); Map(EAct::Move, EKeys::D);
	Map(EAct::Move, EKeys::Gamepad_Left2D);
	Map(EAct::Look, EKeys::Mouse2D, false, false, true); Map(EAct::Look, EKeys::Gamepad_Right2D, false, false, true);
	// the football-game layout
	Map(EAct::Pass, EKeys::J); Map(EAct::Pass, EKeys::Gamepad_FaceButton_Bottom);
	Map(EAct::Kick, EKeys::K); Map(EAct::Kick, EKeys::F); Map(EAct::Kick, EKeys::LeftMouseButton); Map(EAct::Kick, EKeys::Gamepad_FaceButton_Right);
	Map(EAct::Lob, EKeys::L); Map(EAct::Lob, EKeys::Gamepad_FaceButton_Left);
	Map(EAct::Through, EKeys::I); Map(EAct::Through, EKeys::Gamepad_FaceButton_Top);
	Map(EAct::Sprint, EKeys::LeftShift); Map(EAct::Sprint, EKeys::Gamepad_RightTrigger);
	Map(EAct::Finesse, EKeys::U); Map(EAct::Finesse, EKeys::Gamepad_RightShoulder);
	Map(EAct::Jump, EKeys::SpaceBar); Map(EAct::Jump, EKeys::Gamepad_LeftShoulder);
	Map(EAct::Call, EKeys::B);
	// match options: camera, ground, difficulty, player 2
	Map(EAct::Camera, EKeys::C); Map(EAct::Camera, EKeys::Gamepad_Special_Left);
	Map(EAct::Venue, EKeys::V); Map(EAct::Venue, EKeys::Gamepad_DPad_Up);
	Map(EAct::Difficulty, EKeys::O); Map(EAct::Difficulty, EKeys::Gamepad_DPad_Right);
	Map(EAct::Player2, EKeys::P); Map(EAct::Player2, EKeys::Gamepad_DPad_Left);
	// player 2 on the keyboard (only the first player hears the keyboard, so Cam passes these on)
	Map(EAct::P2Move, EKeys::Up, false, true); Map(EAct::P2Move, EKeys::Down, true, true); Map(EAct::P2Move, EKeys::Left, true); Map(EAct::P2Move, EKeys::Right);
	Map(EAct::P2Pass, EKeys::Comma); Map(EAct::P2Kick, EKeys::Period); Map(EAct::P2Lob, EKeys::Slash); Map(EAct::P2Through, EKeys::Apostrophe); Map(EAct::P2Sprint, EKeys::RightShift);
}

void ACamCharacter::SetupPlayerInputComponent(UInputComponent* PIC)
{
	Super::SetupPlayerInputComponent(PIC);
	BuildInput();
	if (APlayerController* PC = Cast<APlayerController>(Controller))
		if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(PC->GetLocalPlayer())) { Sub->ClearAllMappings(); Sub->AddMappingContext(Mapping, 0); }
	if (UEnhancedInputComponent* EIC = Cast<UEnhancedInputComponent>(PIC))
	{
		auto Press = [&](int32 Act, void (ACamCharacter::*Fn)()) { EIC->BindAction(Actions[Act], ETriggerEvent::Started, this, Fn); };
		auto Hold = [&](int32 Act, void (ACamCharacter::*On)(), void (ACamCharacter::*Off)()) { EIC->BindAction(Actions[Act], ETriggerEvent::Started, this, On); EIC->BindAction(Actions[Act], ETriggerEvent::Completed, this, Off); };
		EIC->BindAction(Actions[EAct::Move], ETriggerEvent::Triggered, this, &ACamCharacter::Move);
		EIC->BindAction(Actions[EAct::Move], ETriggerEvent::Completed, this, &ACamCharacter::Move);
		EIC->BindAction(Actions[EAct::Look], ETriggerEvent::Triggered, this, &ACamCharacter::Look);
		EIC->BindAction(Actions[EAct::Jump], ETriggerEvent::Started, this, &ACamCharacter::DoJump);
		EIC->BindAction(Actions[EAct::Jump], ETriggerEvent::Completed, this, &ACamCharacter::StopJumping);
		Hold(EAct::Sprint, &ACamCharacter::SprintOn, &ACamCharacter::SprintOff);
		Hold(EAct::Kick, &ACamCharacter::KickStart, &ACamCharacter::KickRelease);
		Hold(EAct::Lob, &ACamCharacter::LobStart, &ACamCharacter::LobRelease);
		Hold(EAct::Finesse, &ACamCharacter::FinesseOn, &ACamCharacter::FinesseOff);
		Press(EAct::Pass, &ACamCharacter::PassPress); Press(EAct::Through, &ACamCharacter::ThroughPress); Press(EAct::Call, &ACamCharacter::CallBall);
		Press(EAct::Camera, &ACamCharacter::KeyCamera); Press(EAct::Venue, &ACamCharacter::KeyVenue); Press(EAct::Difficulty, &ACamCharacter::KeyDifficulty); Press(EAct::Player2, &ACamCharacter::KeyPlayer2);
		EIC->BindAction(Actions[EAct::P2Move], ETriggerEvent::Triggered, this, &ACamCharacter::P2Move);
		EIC->BindAction(Actions[EAct::P2Move], ETriggerEvent::Completed, this, &ACamCharacter::P2Move);
		Hold(EAct::P2Kick, &ACamCharacter::P2KickStart, &ACamCharacter::P2KickRelease);
		Hold(EAct::P2Lob, &ACamCharacter::P2LobStart, &ACamCharacter::P2LobRelease);
		Hold(EAct::P2Sprint, &ACamCharacter::P2SprintOn, &ACamCharacter::P2SprintOff);
		Press(EAct::P2Pass, &ACamCharacter::P2Pass); Press(EAct::P2Through, &ACamCharacter::P2Through);
	}
}

static ANunheadGameMode* Mode(const UObject* Ctx) { return Cast<ANunheadGameMode>(UGameplayStatics::GetGameMode(Ctx)); }

void ACamCharacter::Move(const FInputActionValue& V) { MoveInput = V.Get<FVector2D>(); }
void ACamCharacter::Look(const FInputActionValue& V)
{
	const ANunheadGameMode* GM = Mode(this); if (GM && GM->IsTVCamera()) return;   // the TV camera looks after itself
	const FVector2D L = V.Get<FVector2D>(); AddControllerYawInput(L.X * 0.6f); AddControllerPitchInput(L.Y * 0.6f);
}
void ACamCharacter::SprintOn() { GetCharacterMovement()->MaxWalkSpeed = SprintSpeed; }
void ACamCharacter::SprintOff() { GetCharacterMovement()->MaxWalkSpeed = WalkSpeed; }
void ACamCharacter::FinesseOn() { bFinesse = true; }
void ACamCharacter::FinesseOff() { bFinesse = false; }
void ACamCharacter::DoJump() { Jump(); JumpClipHold = 0.3f; PlayClip(JumpAnim, false); }
void ACamCharacter::Landed(const FHitResult& Hit) { Super::Landed(Hit); bHeaderDone = false; JumpClipHold = 0.f; }
void ACamCharacter::KeyCamera() { if (ANunheadGameMode* GM = Mode(this)) GM->ToggleCamera(); }
void ACamCharacter::KeyVenue() { if (ANunheadGameMode* GM = Mode(this)) GM->NextVenue(); }
void ACamCharacter::KeyDifficulty() { if (ANunheadGameMode* GM = Mode(this)) GM->CycleDifficulty(); }
void ACamCharacter::KeyPlayer2() { if (ANunheadGameMode* GM = Mode(this)) GM->CyclePlayer2(); }

ACamCharacter* ACamCharacter::Other() const
{
	if (bPlayer2) return nullptr;
	for (TActorIterator<ACamCharacter> It(GetWorld()); It; ++It) if (*It != this && It->bPlayer2) return *It;
	return nullptr;
}
void ACamCharacter::P2Move(const FInputActionValue& V) { if (ACamCharacter* P = Other()) P->ExtMove(V.Get<FVector2D>()); }
void ACamCharacter::P2KickStart() { if (ACamCharacter* P = Other()) P->KickStart(); }
void ACamCharacter::P2KickRelease() { if (ACamCharacter* P = Other()) P->KickRelease(); }
void ACamCharacter::P2Pass() { if (ACamCharacter* P = Other()) P->PassPress(); }
void ACamCharacter::P2Through() { if (ACamCharacter* P = Other()) P->ThroughPress(); }
void ACamCharacter::P2LobStart() { if (ACamCharacter* P = Other()) P->LobStart(); }
void ACamCharacter::P2LobRelease() { if (ACamCharacter* P = Other()) P->LobRelease(); }
void ACamCharacter::P2SprintOn() { if (ACamCharacter* P = Other()) P->SprintOn(); }
void ACamCharacter::P2SprintOff() { if (ACamCharacter* P = Other()) P->SprintOff(); }

AFootball* ACamCharacter::NearestBall(float MaxDist) const
{
	AFootball* Best = nullptr; float BestD = MaxDist;
	for (TActorIterator<AFootball> It(GetWorld()); It; ++It) { const float D = FVector::Dist2D(It->GetActorLocation(), GetActorLocation()); if (D < BestD) { BestD = D; Best = *It; } }
	return Best;
}

AGoal* ACamCharacter::AttackGoal() const
{
	for (TActorIterator<AGoal> It(GetWorld()); It; ++It) if (It->DefendingTeam != Team) return *It;
	return nullptr;
}

FVector ACamCharacter::AimDir() const
{
	const FVector2D In = MoveInput + ExtInput;
	if (Controller && In.SizeSquared() > 0.04f)
	{
		const FRotator Yaw(0, Controller->GetControlRotation().Yaw, 0);
		const FVector D = FRotationMatrix(Yaw).GetUnitAxis(EAxis::X) * In.Y + FRotationMatrix(Yaw).GetUnitAxis(EAxis::Y) * In.X;
		if (!D.IsNearlyZero()) return D.GetSafeNormal2D();
	}
	return GetActorForwardVector().GetSafeNormal2D();
}

// without the ball a button is a tackle: a lunge at it
void ACamCharacter::Tackle(float Speed, float Range)
{
	if (TackleCooldown > 0.f || GetCharacterMovement()->IsFalling()) return;
	AFootball* Ball = NearestBall(Range); if (!Ball) return;
	const FVector To = (Ball->GetActorLocation() - GetActorLocation()).GetSafeNormal2D(); if (To.IsNearlyZero()) return;
	LaunchCharacter(To * Speed, true, false); TackleCooldown = 0.7f; LastTouch = TEXT("tackle");
}

void ACamCharacter::KickStart() { bCharging = true; KickCharge = 0.f; ChargeHeld = 0.f; }

void ACamCharacter::KickRelease()
{
	if (!bCharging) return; bCharging = false;
	const float Charge = KickCharge; KickCharge = 0.f; ChargeHeld = 0.f;
	AFootball* Ball = NearestBall(KickReach);
	if (!Ball) { Tackle(1000.f, 500.f); return; }
	// shoot the way the stick points; a shot roughly at the goal is placed between the posts, on the side the stick leans
	FVector Dir = AimDir(); float Power = 650.f + Charge * 2200.f, Curl = 0.f;   // 6.5 .. 28.5 m/s
	if (const AGoal* G = AttackGoal())
	{
		const FVector To = G->GetActorLocation() - Ball->GetActorLocation(); const float D = To.Size2D(); const FVector U = To.GetSafeNormal2D();
		const float Dot = U.X * Dir.X + U.Y * Dir.Y, Cross = U.X * Dir.Y - U.Y * Dir.X;
		if (Dot > 0.72f && D < 4800.f)
		{
			const float Half = FMath::Max(10.f, G->Width * 0.5f - 70.f), Lat = FMath::Clamp(Cross / Dot * D, -Half, Half);
			Dir = (FVector(U.X, U.Y, 0) * D + FVector(-U.Y, U.X, 0) * Lat).GetSafeNormal2D();
			if (bFinesse) { Power *= 0.82f; Curl = Lat >= 0.f ? -0.9f : 0.9f; }
		}
	}
	const float Loft = Charge < 0.25f ? 0.05f : 0.12f + Charge * 0.3f;
	SetActorRotation(Dir.Rotation());
	Ball->Kick(Dir, Power, Curl, Loft, Who());
	LastTouch = TEXT("shot");
	if (!bPlayer2 && Charge > 0.95f && CheerSound && FMath::FRand() < 0.2f) UGameplayStatics::PlaySoundAtLocation(this, CheerSound, GetActorLocation());
}

void ACamCharacter::PassPress() { DoPass(false); }
void ACamCharacter::ThroughPress() { DoPass(true); }

void ACamCharacter::DoPass(bool bThrough)
{
	AFootball* Ball = NearestBall(KickReach);
	if (!Ball) { Tackle(850.f, 500.f); return; }
	// to the team-mate the stick points at (bots and the other human), a little nearer preferred
	const FVector Dir = AimDir(), Me = GetActorLocation(); FVector Best = FVector::ZeroVector; bool bFound = false; float BestScore = -1e9f;
	auto Consider = [&](const FVector& Loc, const FVector& Vel) {
		const FVector To = Loc - Me; const float D = To.Size2D(); if (D < 250.f || D > 5500.f) return;
		const float C = FVector::DotProduct(To.GetSafeNormal2D(), Dir); if (C < 0.2f) return;
		const float S = C * 2.f - D / 4000.f; if (S > BestScore) { BestScore = S; Best = Loc + Vel * 0.35f; bFound = true; }   // lead a moving runner
	};
	for (TActorIterator<ABotPlayer> It(GetWorld()); It; ++It) if (It->Team == Team && It->BotRole != EBotRole::Keeper) Consider(It->GetActorLocation(), It->GetVelocity());
	for (TActorIterator<ACamCharacter> It(GetWorld()); It; ++It) if (*It != this && It->Team == Team) Consider(It->GetActorLocation(), It->GetVelocity());
	FVector Target = bFound ? Best : Ball->GetActorLocation() + Dir * 1200.f;
	if (bFound && bThrough) if (const AGoal* G = AttackGoal()) Target += (G->GetActorLocation() - Target).GetSafeNormal2D() * 800.f;   // into the space ahead of the runner
	const FVector To = Target - Ball->GetActorLocation(); const float D = To.Size2D();
	SetActorRotation(To.GetSafeNormal2D().Rotation());
	Ball->Kick(To.GetSafeNormal2D(), FMath::Clamp(350.f + D * 0.75f + (bThrough ? 150.f : 0.f), 600.f, 2100.f), 0.f, D > 1500.f ? 0.12f : 0.04f, Who());
	LastTouch = bThrough ? TEXT("through ball") : TEXT("pass");
}

void ACamCharacter::LobStart()
{
	// with the ball: hold for distance. Without it: a slide tackle
	if (!NearestBall(KickReach)) { Tackle(1400.f, 700.f); bLobbing = false; return; }
	bLobbing = true; LobHeld = 0.f;
}

void ACamCharacter::LobRelease()
{
	if (!bLobbing) return; bLobbing = false;
	const float Charge = FMath::Min(1.f, LobHeld / 0.9f); LobHeld = 0.f;
	AFootball* Ball = NearestBall(KickReach); if (!Ball) return;
	const FVector Dir = AimDir(); SetActorRotation(Dir.Rotation());
	Ball->Kick(Dir, 1000.f + Charge * 1200.f, 0.f, 0.75f, Who());
	LastTouch = TEXT("lob");
}

void ACamCharacter::CallBall()
{
	AFootball* Ball = NearestBall(CallBallRange); if (!Ball) return;
	const FVector To = GetActorLocation() - Ball->GetActorLocation(); const float D = To.Size2D(); if (D < 120.f) return;
	Ball->Kick(To.GetSafeNormal2D(), FMath::Clamp(D * 0.9f, 400.f, 1500.f), 0.f, D > 1200.f ? 0.15f : 0.05f, TEXT("call"));
	LastTouch = TEXT("call");
}

void ACamCharacter::TryHeader()
{
	// jumping into the ball at head height heads it the way the stick points
	if (bHeaderDone || !GetCharacterMovement()->IsFalling()) return;
	AFootball* Ball = NearestBall(140.f); if (!Ball) return;
	const float Dz = Ball->GetActorLocation().Z - GetActorLocation().Z;     // the capsule centre is 72 cm above the feet
	if (Dz < 20.f || Dz > 150.f) return;
	Ball->Kick(AimDir(), 1500.f, 0.f, 0.1f, Who());
	bHeaderDone = true; LastTouch = TEXT("header");
	if (HeaderSound) UGameplayStatics::PlaySoundAtLocation(this, HeaderSound, GetActorLocation());
}

void ACamCharacter::OnGoal(bool bHomeScored) { if (bPlayer2) return; if (bHomeScored) { Goals++; if (CheerSound && FMath::FRand() < 0.5f) UGameplayStatics::PlaySoundAtLocation(this, CheerSound, GetActorLocation()); } }

void ACamCharacter::UpdateAnimation(float Dt)
{
	JumpClipHold -= Dt;
	const float Speed = GetVelocity().Size2D();
	if (CurrentClip == JumpAnim && JumpAnim && (JumpClipHold > 0.f || GetCharacterMovement()->IsFalling())) return;   // the jump clip plays out in the air
	if (MoveBlend)
	{
		if (CurrentClip) BackToMoveBlend();
		if (UAnimSingleNodeInstance* Node = GetMesh()->GetSingleNodeInstance()) Node->SetBlendSpacePosition(FVector(Speed, 0, 0));
	}
	else if (Speed > 60.f) PlayClip(RunAnim, true); else PlayClip(IdleAnim, true);
}

void ACamCharacter::UpdateCamera(float Dt)
{
	// the camera backs off as the ball gets further away, so a long pass or a shot stays in frame
	float Want = BaseArm;
	if (AFootball* Ball = NearestBall(5000.f)) { const float D = FVector::Dist2D(Ball->GetActorLocation(), GetActorLocation()); Want = FMath::Clamp(BaseArm + (D - 400.f) * 0.22f, BaseArm, BaseArm + CameraPullBack); }
	Boom->TargetArmLength = FMath::FInterpTo(Boom->TargetArmLength, Want, Dt, 2.f);
	Boom->SocketOffset.Z = 70.f + (Boom->TargetArmLength - BaseArm) * 0.25f;
}

void ACamCharacter::Tick(float Dt)
{
	Super::Tick(Dt);
	TackleCooldown -= Dt;
	// the stick (and, for player 2, the arrow keys) moves relative to the camera
	const FVector2D In = MoveInput + ExtInput;
	if (Controller && !In.IsNearlyZero())
	{
		const FRotator Yaw(0, Controller->GetControlRotation().Yaw, 0);
		AddMovementInput(FRotationMatrix(Yaw).GetUnitAxis(EAxis::X), FMath::Clamp(In.Y, -1.f, 1.f)); AddMovementInput(FRotationMatrix(Yaw).GetUnitAxis(EAxis::Y), FMath::Clamp(In.X, -1.f, 1.f));
	}
	if (bCharging) { ChargeHeld += Dt; KickCharge = FMath::Min(1.f, ChargeHeld / 1.1f); }
	if (bLobbing) LobHeld += Dt;
	// auto-dribble: running into the ball nudges it along in front
	DribbleCooldown -= Dt;
	if (DribbleCooldown <= 0.f && GetVelocity().Size2D() > 120.f && !GetCharacterMovement()->IsFalling())
		if (AFootball* Ball = NearestBall(75.f)) { const FVector Fwd = GetVelocity().GetSafeNormal2D(); if (Ball->GetVelocity2D().Size() < 350.f) { Ball->Kick(Fwd, GetVelocity().Size2D() * 1.25f, 0.f, 0.02f, Who()); DribbleCooldown = 0.35f; } }
	TryHeader();
	UpdateAnimation(Dt);
	UpdateCamera(Dt);
}
