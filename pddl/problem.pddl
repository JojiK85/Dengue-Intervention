;;; Dengue Intervention Problem Instance
;;; Target Wards: ZONE_CENTRAL, ZONE_NORTH, ZONE_SOUTH

(define (problem dengue-outbreak-containment)
  (:domain dengue-intervention)
  (:objects
    ZONE_CENTRAL - zone ZONE_NORTH - zone ZONE_SOUTH - zone
  )

  (:init
    (zone-active ZONE_CENTRAL)
    (zone-active ZONE_NORTH)
    (zone-active ZONE_SOUTH)
  )

  (:goal
    (and
      (follow-up-recorded ZONE_CENTRAL)
    (follow-up-recorded ZONE_NORTH)
    (follow-up-recorded ZONE_SOUTH)
    )
  )
)
