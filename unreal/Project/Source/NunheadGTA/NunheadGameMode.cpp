#include "NunheadGameMode.h"
#include "NunheadGTA.h"
#include "Football.h"
#include "CamCharacter.h"
#include "NunheadHUD.h"
#include "BotPlayer.h"
#include "MatchVenue.h"
#include "Kismet/GameplayStatics.h"
#include "Components/AudioComponent.h"
#include "Sound/SoundBase.h"
#include "Sound/SoundWave.h"
#include "Scalability.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Engine/GameViewportClient.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Misc/ConfigCacheIni.h"
#include "UnrealClient.h"
#include "CollisionQueryParams.h"
#include "EngineUtils.h"

static const FNunheadDiff GDiffs[3] = {
	{ TEXT("Amateur"),      1.f,   1.f,  0.f,  0.25f, 1900.f, 1.f,   false, false },
	{ TEXT("Professional"), 1.15f, 1.2f, 25.f, 0.17f, 2150.f, 0.75f, false, true },
	{ TEXT("Legendary"),    1.32f, 1.5f, 55.f, 0.07f, 2500.f, 0.5f,  true,  true },
};

ANunheadGameMode::ANunheadGameMode()
{
	PrimaryActorTick.bCanEverTick = true;
	DefaultPawnClass = ACamCharacter::StaticClass();
	HUDClass = ANunheadHUD::StaticClass();
}

const FNunheadDiff& ANunheadGameMode::Diff() const { return GDiffs[FMath::Clamp(Difficulty, 0, 2)]; }

void ANunheadGameMode::BeginPlay()
{
	Super::BeginPlay();
	if (bForceEpicScalability) { Scalability::FQualityLevels L = Scalability::GetQualityLevels(); L.SetFromSingleQualityLevel(3); Scalability::SetQualityLevels(L); }
	if (Difficulty < 0) { int32 Saved = 0; GConfig->GetInt(TEXT("NunheadGTA"), TEXT("Difficulty"), Saved, GGameUserSettingsIni); Difficulty = Saved; }
	Difficulty = FMath::Clamp(Difficulty, 0, 2);
	for (TActorIterator<AFootball> It(GetWorld()); It; ++It) { Ball = *It; break; }
	for (TActorIterator<AGoal> It(GetWorld()); It; ++It) { if (It->DefendingTeam == ETeam::Home) HomeGoal = *It; else AwayGoal = *It; }
	AGoal* Home = HomeGoal; AGoal* Away = AwayGoal;
	if (Home && Away)
	{
		PitchCentre = (Home->GetActorLocation() + Away->GetActorLocation()) * 0.5f;
		PitchAxis = (Away->GetActorLocation() - Home->GetActorLocation()).GetSafeNormal2D();
		PitchHalfLength = FVector::Dist2D(Home->GetActorLocation(), Away->GetActorLocation()) * 0.5f;
		if (Home->PitchHalfWidth > 0.f) PitchHalfWidth = Home->PitchHalfWidth;
	}
	else if (Ball) PitchCentre = Ball->GetActorLocation();
	UE_LOG(LogNunhead, Log, TEXT("Pitch centre (%.0f, %.0f), axis (%.2f, %.2f), half length %.0f, half width %.0f"), PitchCentre.X, PitchCentre.Y, PitchAxis.X, PitchAxis.Y, PitchHalfLength, PitchHalfWidth);
	if (Ball)
	{
		GroundZ = Ball->GetActorLocation().Z;
		FHitResult H; FCollisionQueryParams P; P.AddIgnoredActor(Ball); const FVector S = Ball->GetActorLocation() + FVector(0, 0, 500.f);
		if (GetWorld()->LineTraceSingleByChannel(H, S, S - FVector(0, 0, 10000.f), ECC_Visibility, P)) GroundZ = H.ImpactPoint.Z;
		UE_LOG(LogNunhead, Log, TEXT("Pitch surface at Z = %.0f"), GroundZ);
	}
	// each bot's place in the line-up, as fractions of the pitch, so the teams can set up again at another ground
	const FVector Side0 = FVector::CrossProduct(FVector::UpVector, PitchAxis);
	for (TActorIterator<ABotPlayer> It(GetWorld()); It; ++It)
	{
		const FVector L = It->GetActorLocation() - PitchCentre; const float Along = FVector::DotProduct(L, PitchAxis), Across = FVector::DotProduct(L, Side0);
		Bots.Add(*It);
		BotSpots.Add(It->BotRole == EBotRole::Keeper ? FVector2D(Along < 0.f ? -2.f : 2.f, 0.f) : FVector2D(Along / FMath::Max(1.f, PitchHalfLength), Across / FMath::Max(1.f, PitchHalfWidth)));
	}
	// the grounds in the level; the one the goals already stand at is the current one
	for (TActorIterator<AMatchVenue> It(GetWorld()); It; ++It) Venues.Add(*It);
	Venues.Sort([](const AMatchVenue& A, const AMatchVenue& B) { return A.GetName() < B.GetName(); });
	for (int32 i = 0; i < Venues.Num(); i++) if (FVector::Dist2D(Venues[i]->GetActorLocation(), PitchCentre) < 800.f) { VenueIndex = i; HomeName = Venues[i]->HomeName; AwayName = Venues[i]->AwayName; VenueName = Venues[i]->DisplayName; }
	UE_LOG(LogNunhead, Log, TEXT("%d grounds, playing at %s, difficulty %s"), Venues.Num(), *VenueName, Diff().Name);
	TimeLeft = MatchLength;
	auto Load = [](const FString& P) -> USoundBase* { return P.IsEmpty() ? nullptr : LoadObject<USoundBase>(nullptr, *P); };
	CrowdLoop = Load(CrowdLoopPath); CrowdGoal = Load(CrowdGoalPath); CrowdGroan = Load(CrowdGroanPath); Whistle = Load(WhistlePath);
	Yay = Load(YayPath); Woohoo = Load(WoohooPath); Ooh = Load(OohPath); OhNo = Load(OhNoPath);
	if (USoundWave* W = Cast<USoundWave>(CrowdLoop)) W->bLooping = true;
	if (CrowdLoop) CrowdAC = UGameplayStatics::SpawnSound2D(this, CrowdLoop, CrowdVolume, 1.f, 0.f, nullptr, false, false);
	Feed(TEXT("Nunhead Green. A / J pass, B / K shoot (hold for power), X / L lob, Y / I through ball, RT / Shift sprint. Touch the ball to kick off."), 8.f);
}

void ANunheadGameMode::Play2D(USoundBase* Sound, float Volume) { if (Sound) UGameplayStatics::PlaySound2D(this, Sound, Volume); }

void ANunheadGameMode::StartMatch()
{
	ScoreHome = ScoreAway = 0; TimeLeft = MatchLength; bMatchOn = true; bFullTime = false; CelebrateT = 0; OutT = 0;
	Play2D(Whistle);
	Feed(FString::Printf(TEXT("KICK OFF!  %s v %s  (%s)"), *HomeName, *AwayName, Diff().Name), 3.f);
}

void ANunheadGameMode::EndMatch()
{
	bMatchOn = false; bFullTime = true;
	Play2D(Whistle); Play2D(Whistle, 0.8f);
	const FString Result = ScoreHome > ScoreAway ? FString::Printf(TEXT("FULL TIME: %s win!"), *HomeName) : ScoreHome < ScoreAway ? FString::Printf(TEXT("FULL TIME: %s win"), *AwayName) : FString(TEXT("FULL TIME: a draw"));
	if (ScoreHome > ScoreAway) { Play2D(CrowdGoal); Play2D(Woohoo); } else if (ScoreHome < ScoreAway) { Play2D(CrowdGroan); Play2D(OhNo); }
	Feed(Result, 8.f);
}

void ANunheadGameMode::Feed(const FString& Text, float Seconds) { Message = Text; MessageT = Seconds; UE_LOG(LogNunhead, Log, TEXT("%s"), *Text); }

void ANunheadGameMode::ResetPlay()
{
	if (Ball) Ball->ResetToSpawn();
	for (TActorIterator<ABotPlayer> It(GetWorld()); It; ++It) It->ReturnHome();
}

// ---- options -------------------------------------------------------------------------------------------------------

void ANunheadGameMode::CycleDifficulty()
{
	Difficulty = (FMath::Clamp(Difficulty, 0, 2) + 1) % 3;
	GConfig->SetInt(TEXT("NunheadGTA"), TEXT("Difficulty"), Difficulty, GGameUserSettingsIni); GConfig->Flush(false, GGameUserSettingsIni);
	Feed(FString::Printf(TEXT("Difficulty: %s"), Diff().Name), 3.f);
}

void ANunheadGameMode::ToggleCamera()
{
	if (Player2Mode != 0) { Feed(TEXT("Two players share the TV camera")); return; }
	bTVCamera = !bTVCamera;
	Feed(bTVCamera ? TEXT("TV camera") : TEXT("Camera behind Cam"));
}

void ANunheadGameMode::NextVenue()
{
	if (Venues.Num() < 2) { Feed(TEXT("This level has only one ground")); return; }
	SetVenue((FMath::Max(VenueIndex, 0) + 1) % Venues.Num());
}

void ANunheadGameMode::CyclePlayer2() { SetPlayer2((Player2Mode + 1) % 3); }

void ANunheadGameMode::TraceGround()
{
	// from just above the centre spot, so a stand's roof is never taken for the pitch
	FHitResult H; FCollisionQueryParams P; if (Ball) P.AddIgnoredActor(Ball);
	for (TActorIterator<ACharacter> It(GetWorld()); It; ++It) P.AddIgnoredActor(*It);
	const FVector S = PitchCentre + FVector(0, 0, 150.f);
	if (GetWorld()->LineTraceSingleByChannel(H, S, S - FVector(0, 0, 800.f), ECC_Visibility, P)) GroundZ = H.ImpactPoint.Z;
}

void ANunheadGameMode::SetVenue(int32 Index)
{
	if (!Venues.IsValidIndex(Index) || !HomeGoal || !AwayGoal) return;
	const AMatchVenue* V = Venues[Index]; VenueIndex = Index;
	PitchCentre = V->GetActorLocation(); PitchAxis = V->GetActorForwardVector().GetSafeNormal2D();
	PitchHalfLength = V->HalfLength; PitchHalfWidth = V->HalfWidth + 60.f;
	HomeName = V->HomeName; AwayName = V->AwayName; VenueName = V->DisplayName;
	GroundZ = PitchCentre.Z; TraceGround();
	const float Yaw = PitchAxis.Rotation().Yaw; const FVector Side = FVector::CrossProduct(FVector::UpVector, PitchAxis);
	auto PutGoal = [&](AGoal* G, float Sign) {
		FVector L = PitchCentre + PitchAxis * (PitchHalfLength * Sign); L.Z = GroundZ;
		G->Width = V->GoalWidth; G->Height = V->GoalHeight;
		G->SetActorLocationAndRotation(L, FRotator(0.f, Sign > 0.f ? Yaw + 180.f : Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
		G->Layout();
	};
	PutGoal(HomeGoal, -1.f); PutGoal(AwayGoal, 1.f);
	if (Ball) { Ball->SpawnPoint = FVector(PitchCentre.X, PitchCentre.Y, GroundZ + 40.f); }
	for (int32 i = 0; i < Bots.Num(); i++)
	{
		if (!Bots[i]) continue;
		const FVector2D S = BotSpots[i]; const bool bKeeper = FMath::Abs(S.X) > 1.5f;
		const float Along = bKeeper ? FMath::Sign(S.X) * (PitchHalfLength - 120.f) : S.X * PitchHalfLength, Across = bKeeper ? 0.f : S.Y * V->HalfWidth;
		FVector L = PitchCentre + PitchAxis * Along + Side * Across; L.Z = GroundZ + 100.f;
		Bots[i]->SetHome(L, Bots[i]->Team == ETeam::Away ? Yaw + 180.f : Yaw);
	}
	ScoreHome = ScoreAway = 0; TimeLeft = MatchLength; bMatchOn = false; bFullTime = false; CelebrateT = 0.f; OutT = 0.f; ReplayLock = 0.f;
	ResetPlay(); PlaceHumans();
	Feed(FString::Printf(TEXT("%s:  %s v %s.  Touch the ball to kick off."), *VenueName, *HomeName, *AwayName), 5.f);
	UE_LOG(LogNunhead, Log, TEXT("Venue %s: centre (%.0f, %.0f), ground Z %.0f, half length %.0f, half width %.0f"), *V->VenueId, PitchCentre.X, PitchCentre.Y, GroundZ, PitchHalfLength, PitchHalfWidth);
}

void ANunheadGameMode::PlaceHumans()
{
	// Cam left of the centre spot in his own half, player 2 on the other side of it (in their own half)
	const FVector Side = FVector::CrossProduct(FVector::UpVector, PitchAxis); const float Yaw = PitchAxis.Rotation().Yaw;
	const float Wd = FMath::Max(100.f, PitchHalfWidth - 60.f);
	for (TActorIterator<ACamCharacter> It(GetWorld()); It; ++It)
	{
		const bool bAway = It->Team == ETeam::Away;
		FVector L = PitchCentre + PitchAxis * (PitchHalfLength * (bAway ? 0.2f : -0.2f)) + Side * (Wd * (It->bPlayer2 ? -0.2f : 0.2f)); L.Z = GroundZ + 120.f;
		It->GetCharacterMovement()->StopMovementImmediately();
		It->SetActorLocationAndRotation(L, FRotator(0.f, bAway ? Yaw + 180.f : Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
		if (AController* C = It->GetController()) C->SetControlRotation(FRotator(-10.f, bAway ? Yaw + 180.f : Yaw, 0.f));
	}
}

void ANunheadGameMode::SetPlayer2(int32 Mode)
{
	Player2Mode = FMath::Clamp(Mode, 0, 2);
	if (Player2Mode == 0)
	{
		if (P2PC) { UGameplayStatics::RemovePlayer(P2PC, true); P2PC = nullptr; }
		Feed(TEXT("Player 2: off")); return;
	}
	if (!P2PC)
	{
		// one screen for both: the TV camera, no split
		if (UGameViewportClient* VP = GetWorld()->GetGameViewport()) VP->SetForceDisableSplitscreen(true);
		P2PC = UGameplayStatics::CreatePlayer(this, -1, true);
		if (!P2PC) { Player2Mode = 0; Feed(TEXT("Could not add player 2")); return; }
	}
	Feed(FString::Printf(TEXT("Player 2 plays for %s.  Second controller, or arrows with , pass  . shoot  / lob"), Player2Mode == 1 ? *HomeName : *AwayName), 6.f);
}

void ANunheadGameMode::UpdatePlayer2()
{
	if (Player2Mode == 0 || !P2PC) return;
	ACamCharacter* P = Cast<ACamCharacter>(P2PC->GetPawn()); if (!P) return;
	const ETeam Want = Player2Mode == 1 ? ETeam::Home : ETeam::Away;
	if (P->bPlayer2 && P->Team == Want) return;
	P->BecomePlayer2(Want);
	const FVector Side = FVector::CrossProduct(FVector::UpVector, PitchAxis); const float Yaw = PitchAxis.Rotation().Yaw, Wd = FMath::Max(100.f, PitchHalfWidth - 60.f);
	FVector L = PitchCentre + PitchAxis * (PitchHalfLength * (Want == ETeam::Away ? 0.2f : -0.2f)) - Side * (Wd * 0.2f); L.Z = GroundZ + 120.f;
	P->SetActorLocationAndRotation(L, FRotator(0.f, Want == ETeam::Away ? Yaw + 180.f : Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
}

void ANunheadGameMode::UpdateTV(float Dt)
{
	APlayerController* PC0 = GetWorld()->GetFirstPlayerController(); if (!PC0) return;
	if (!IsTVCamera())
	{
		if (bTVActive) { bTVActive = false; if (PC0->GetPawn()) PC0->SetViewTargetWithBlend(PC0->GetPawn(), 0.4f); }
		return;
	}
	// on the touchline, up in the stand, following the ball along the pitch; Cam's side attacks toward screen right
	const FVector Side = FVector::CrossProduct(FVector::UpVector, PitchAxis); const bool bBig = PitchHalfLength > 3000.f;
	const FVector B = Ball ? Ball->GetActorLocation() : PitchCentre, L = B - PitchCentre;
	const float Along = FMath::Clamp(FVector::DotProduct(L, PitchAxis), -PitchHalfLength, PitchHalfLength), Across = FMath::Clamp(FVector::DotProduct(L, Side), -PitchHalfWidth, PitchHalfWidth);
	FVector Focus = PitchCentre + PitchAxis * (Along * 0.85f) + Side * (Across * 0.35f); Focus.Z = GroundZ + 80.f;
	FVector Pos = PitchCentre + PitchAxis * (Along * 0.7f) + Side * (PitchHalfWidth + (bBig ? 950.f : 260.f)); Pos.Z = GroundZ + (bBig ? 950.f : 300.f);	// a park pitch: low, under the trees
	if (!TVCam)
	{
		TVCam = GetWorld()->SpawnActor<ACameraActor>(Pos, (Focus - Pos).Rotation());
		if (!TVCam) return;
		TVCam->GetCameraComponent()->bConstrainAspectRatio = false;
	}
	TVCam->GetCameraComponent()->SetFieldOfView(bBig ? 55.f : 85.f);
	const bool bJump = !bTVActive || FVector::Dist(TVCam->GetActorLocation(), Pos) > 4000.f;
	const FVector NewPos = bJump ? Pos : FMath::VInterpTo(TVCam->GetActorLocation(), Pos, Dt, 3.f);
	const FRotator Want = (Focus - NewPos).Rotation();
	TVCam->SetActorLocationAndRotation(NewPos, bJump ? Want : FMath::RInterpTo(TVCam->GetActorRotation(), Want, Dt, 5.f));
	if (!bTVActive || PC0->GetViewTarget() != TVCam) { PC0->SetViewTargetWithBlend(TVCam, bTVActive ? 0.f : 0.4f); bTVActive = true; }
	// the sticks steer relative to the screen: every player's control yaw is the camera's
	const float Yaw = (-Side).Rotation().Yaw;
	for (FConstPlayerControllerIterator It = GetWorld()->GetPlayerControllerIterator(); It; ++It) if (APlayerController* PC = It->Get()) PC->SetControlRotation(FRotator(-10.f, Yaw, 0.f));
}

// ---- match -----------------------------------------------------------------------------------------------------------

void ANunheadGameMode::BallInGoal(AGoal* Goal, AFootball* InBall)
{
	if (!bMatchOn || CelebrateT > 0.f || ReplayLock > 0.f || OutT > 0.f) return;
	// a keeper's throw-out or a called ball rolling in is never a goal
	if (InBall->LastKicker == TEXT("keeper") || InBall->LastKicker == TEXT("call")) { OutT = 1.2f; bThrowIn = false; Feed(TEXT("Goal kick")); return; }
	const bool bHomeScores = Goal->DefendingTeam == ETeam::Away;
	if (bHomeScores) ScoreHome++; else ScoreAway++;
	bLastGoalHome = bHomeScores; CelebrateT = 3.5f; ReplayLock = 1.f;
	Play2D(Whistle, 0.7f);
	if (bHomeScores) { Play2D(CrowdGoal); Play2D(FMath::RandBool() ? Yay : Woohoo); } else { Play2D(CrowdGroan); Play2D(OhNo); }
	const bool bP2 = InBall->LastKicker == TEXT("p2") && (bHomeScores == (Player2Mode == 1));
	Feed(bP2 ? FString::Printf(TEXT("GOAL!!!  Player 2 scores for %s"), bHomeScores ? *HomeName : *AwayName) : bHomeScores ? FString::Printf(TEXT("GOAL!!!  %s"), *HomeName) : FString::Printf(TEXT("Goal for %s"), *AwayName), 3.5f);
	for (TActorIterator<ACamCharacter> It(GetWorld()); It; ++It) It->OnGoal(bHomeScores);
}

void ANunheadGameMode::Tick(float Dt)
{
	Super::Tick(Dt);
	Elapsed += Dt;
	// the options a test run (or a shortcut) asks for, once everything has begun play
	if (!bStartApplied && Elapsed > 0.5f)
	{
		bStartApplied = true;
		if (!StartVenue.IsEmpty()) for (int32 i = 0; i < Venues.Num(); i++) if (Venues[i]->VenueId == StartVenue) { SetVenue(i); break; }
		if (StartPlayer2 > 0) SetPlayer2(StartPlayer2);
	}
	UpdatePlayer2();
	UpdateTV(Dt);
	if (AutoScreenshotSeconds > 0.f && AutoScreenshotPitch != 0.f && !bShotTaken && !IsTVCamera() && Elapsed > AutoScreenshotSeconds - 2.f)
		if (APlayerController* PC = GetWorld()->GetFirstPlayerController()) { FRotator R = PC->GetControlRotation(); R.Pitch = AutoScreenshotPitch; PC->SetControlRotation(R); }
	if (AutoScreenshotSeconds > 0.f && !bShotTaken && Elapsed > AutoScreenshotSeconds) { bShotTaken = true; FScreenshotRequest::RequestScreenshot(TEXT("nunhead_auto.png"), true, false); UE_LOG(LogNunhead, Log, TEXT("screenshot requested")); }
	if (MessageT > 0.f) { MessageT -= Dt; if (MessageT <= 0.f) Message.Empty(); }
	if (ReplayLock > 0.f) ReplayLock -= Dt;
	if (CelebrateT > 0.f) { CelebrateT -= Dt; if (CelebrateT <= 0.f) { ResetPlay(); Play2D(Whistle, 0.6f); } return; }
	if (OutT > 0.f) { OutT -= Dt; if (OutT <= 0.f) { if (bThrowIn && Ball) Ball->PlaceAt(ThrowInSpot); else ResetPlay(); } return; }
	const FName Kicker = Ball ? Ball->LastKicker : NAME_None;
	if (!bMatchOn)
	{
		// the match starts the first time a player kicks the ball (not a called ball, not the keeper)
		if (!bFullTime && Ball && (Kicker == TEXT("cam") || Kicker == TEXT("p2") || Kicker == TEXT("bot"))) StartMatch();
		return;
	}
	TimeLeft -= Dt;
	if (TimeLeft <= 0.f) { TimeLeft = 0.f; EndMatch(); return; }
	// out of play: behind a goal line (a near miss when it was Cam's shot), over the side, or lost down a hole
	if (Ball)
	{
		const FVector P = Ball->GetActorLocation(), Local = P - PitchCentre;
		const float Along = FVector::DotProduct(Local, PitchAxis), Across = FVector::DotProduct(Local, FVector::CrossProduct(FVector::UpVector, PitchAxis));
		const bool bBehindLine = FMath::Abs(Along) > PitchHalfLength + 60.f, bWide = FMath::Abs(Across) > PitchHalfWidth, bLost = P.Z < GroundZ - 400.f || FMath::Abs(Along) > PitchHalfLength + 1500.f;
		if (bBehindLine || bWide || bLost)
		{
			const bool bNearMiss = bBehindLine && Along > 0.f && FMath::Abs(Across) < 600.f && (Kicker == TEXT("cam") || (Kicker == TEXT("p2") && Player2Mode == 1));
			OutT = 1.6f; bThrowIn = bWide && !bBehindLine && !bLost;
			if (bThrowIn)
			{
				const FVector Side = FVector::CrossProduct(FVector::UpVector, PitchAxis);
				ThrowInSpot = PitchCentre + PitchAxis * FMath::Clamp(Along, -PitchHalfLength + 200.f, PitchHalfLength - 200.f) + Side * FMath::Sign(Across) * (PitchHalfWidth - 120.f);
				ThrowInSpot.Z = GroundZ + 40.f;
			}
			if (bNearMiss) { Play2D(CrowdGroan, 0.7f); Play2D(Ooh); Feed(TEXT("Ooh, just wide!")); }
			else Feed(bWide ? TEXT("Out of play. Throw in") : TEXT("Goal kick"));
		}
	}
}
