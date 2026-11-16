-- LOCAL PREVIEW ONLY. Sample start dates and fake bookings so the homepage design can be reviewed.
-- Never run against the production database: real cohorts are created by the owner in the admin dashboard.
INSERT INTO cohorts (service_id, start_date, start_time, weeks, capacity, staff_id) VALUES
  (1,  '2027-01-11', '18:00', 6, 7, 1),
  (17, '2027-01-12', '18:00', 6, 7, 1),
  (22, '2027-01-13', '10:00', 6, 7, 2),
  (19, '2027-01-14', '18:00', 6, 7, 1),
  (18, '2027-01-15', '18:00', 6, 7, 1);
INSERT INTO customers (id, name, email) VALUES (900001, 'Sample Customer', 'sample@example.com');
INSERT INTO bookings (public_id, customer_id, service_id, cohort_id, date, start_time, end_time, seats, status)
SELECT 'sample-tue', 900001, 17, id, start_date, start_time, '20:30', 5, 'confirmed' FROM cohorts WHERE service_id = 17;
INSERT INTO bookings (public_id, customer_id, service_id, cohort_id, date, start_time, end_time, seats, status)
SELECT 'sample-thu', 900001, 19, id, start_date, start_time, '20:30', 7, 'confirmed' FROM cohorts WHERE service_id = 19;
