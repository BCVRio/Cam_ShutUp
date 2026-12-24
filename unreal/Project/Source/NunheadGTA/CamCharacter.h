#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "Goal.h"
#include "CamCharacter.generated.h"

class UInputAction; class UInputMappingContext; class USpringArmComponent; class UCameraComponent; class AFootball; class UAnimSequence; class UBlendSpace; class USoundBase;

// A human footballer: Cam, or player 2 on the same screen (on either team). Enhanced Input, keyboard + Xbox pad, laid out
// like a football game: A pass, B shoot (hold for power), X lob, Y through ball, RT sprint, RB finesse, LB jump; without
// the ball A / B tackle and X slides. Keyboard: J pass, K or F shoot, L lob, I through ball, Shift sprint, Space jump.
// Kicks go the way the stick points. Player 2 with no pad of their own plays on the arrow keys ( , pass  . shoot  / lob ),
// which player 1's input passes on. Idle and run switch by speed.
UCLASS(Config=Game)
class NUNHEADGTA_API ACamCharacter : public ACharacter
{
	GENERATED_BODY()
public:
	ACamCharacter();
	UPROPERTY(VisibleAnywhere) USpringArmComponent* Boom;
	UPROPERTY(VisibleAnywhere) UCameraComponent* Camera;
	// assets by path (DefaultGame.ini, filled by the Python import), all optional
	UPROPERTY(Config) FString CamMeshPath; UPROPERTY(Config) FString IdleAnimPath; UPROPERTY(Config) FString RunAnimPath; UPROPERTY(Config) FString JumpAnimPath; UPROPERTY(Config) FString MoveBlendPath;
	UPROPERTY(Config) FString CheerSoundPath; UPROPERTY(Config) FString HeaderSoundPath;
	UPROPERTY(EditAnywhere, Category="Cam") float WalkSpeed = 420.f;
	UPROPERTY(EditAnywhere, Category="Cam") float SprintSpeed = 820.f;
	UPROPERTY(EditAnywhere, Category="Cam") float KickReach = 150.f;
	UPROPERTY(EditAnywhere, Category="Cam") float CallBallRange = 2500.f;
	UPROPERTY(EditAnywhere, Category="Cam") float CameraPullBack = 320.f;   // how far the camera backs off when the ball is far away
	UPROPERTY(BlueprintReadOnly, Category="Cam") float KickCharge = 0.f;
	UPROPERTY(BlueprintReadOnly, Category="Cam") int32 Goals = 0;
	UPROPERTY(BlueprintReadOnly, Category="Cam") FString LastTouch;         // pass / shot / header / call, for the HUD
	UPROPERTY(BlueprintReadOnly, Category="Cam") ETeam Team = ETeam::Home;
	UPROPERTY(BlueprintReadOnly, Category="Cam") bool bPlayer2 = false;
	void OnGoal(bool bHomeScored);
	// the second player takes a team's kit and that team's side
	void BecomePlayer2(ETeam InTeam);
	FName Who() const { return bPlayer2 ? FName(TEXT("p2")) : FName(TEXT("cam")); }
	// the buttons, public so player 1's keyboard can drive player 2
	void ExtMove(const FVector2D& V) { ExtInput = V; }
	void SprintOn(); void SprintOff(); void KickStart(); void KickRelease(); void PassPress(); void ThroughPress(); void LobStart(); void LobRelease();
protected:
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void Landed(const FHitResult& Hit) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;
	void BuildInput();
	void Move(const struct FInputActionValue& V); void Look(const struct FInputActionValue& V);
	void DoJump(); void CallBall(); void FinesseOn(); void FinesseOff();
	void KeyCamera(); void KeyVenue(); void KeyDifficulty(); void KeyPlayer2();
	void P2Move(const struct FInputActionValue& V); void P2KickStart(); void P2KickRelease(); void P2Pass(); void P2Through(); void P2LobStart(); void P2LobRelease(); void P2SprintOn(); void P2SprintOff();
	ACamCharacter* Other() const;          // player 2, from player 1
	void DoPass(bool bThrough);
	void Tackle(float Speed, float Range);
	FVector AimDir() const;                // the way the stick points, else the way he faces
	AGoal* AttackGoal() const;
	void TryHeader();
	void UpdateAnimation(float Dt);
	void UpdateCamera(float Dt);
	AFootball* NearestBall(float MaxDist) const;
	void PlayClip(UAnimSequence* Clip, bool bLoop);
	void BackToMoveBlend();
	UPROPERTY() UInputMappingContext* Mapping = nullptr;
	UPROPERTY() TArray<UInputAction*> Actions;
	UPROPERTY() UAnimSequence* IdleAnim = nullptr; UPROPERTY() UAnimSequence* RunAnim = nullptr; UPROPERTY() UAnimSequence* JumpAnim = nullptr; UPROPERTY() UAnimSequence* CurrentClip = nullptr;
	UPROPERTY() UBlendSpace* MoveBlend = nullptr;
	UPROPERTY() USoundBase* CheerSound = nullptr; UPROPERTY() USoundBase* HeaderSound = nullptr;
	FVector2D MoveInput = FVector2D::ZeroVector; FVector2D ExtInput = FVector2D::ZeroVector;
	bool bCharging = false; float ChargeHeld = 0.f; bool bLobbing = false; float LobHeld = 0.f; bool bFinesse = false; float TackleCooldown = 0.f;
	float DribbleCooldown = 0.f; float JumpClipHold = 0.f; bool bHeaderDone = false; float BaseArm = 420.f;
};
