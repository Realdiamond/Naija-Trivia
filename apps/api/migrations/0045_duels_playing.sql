-- The duels under way move to 'playing' (added in 0044, usable once that migration committed).
-- Their deadlines are worked out again the next time either player or the worker looks at them;
-- until then they keep their old (later) one, so nobody loses a duel early.
UPDATE duels SET state = 'playing'
 WHERE state IN ('wait_b_r1r2', 'wait_a_r2r3', 'wait_b_r3')
    OR (state = 'created' AND EXISTS (
          SELECT 1 FROM duel_rounds r WHERE r.duel_id = duels.id AND r.round_no = 1 AND r.category_id IS NOT NULL));
