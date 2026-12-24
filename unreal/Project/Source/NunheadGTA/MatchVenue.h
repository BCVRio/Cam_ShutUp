#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "MatchVenue.generated.h"

// A ground the match can be played at. The actor sits at the centre spot, on the grass, facing the way the home side
// (Cam's) attacks; build_green.py places one per pitch from world.json's arenas. The game mode moves the goals, the ball
// and both teams to the next one when the player asks (V / D-pad up).
UCLASS()
class NUNHEADGTA_API AMatchVenue : public AActor
{
	GENERATED_BODY()
public:
	AMatchVenue();
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") FString VenueId;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") FString DisplayName;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") FString HomeName = TEXT("ROCCO");
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") FString AwayName = TEXT("ROVERS");
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") float HalfLength = 2000.f;   // cm, centre spot to a goal line
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") float HalfWidth = 900.f;     // cm, centre spot to a touchline
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") float GoalWidth = 500.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Venue") float GoalHeight = 200.f;
};
