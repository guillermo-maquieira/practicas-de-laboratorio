ALTER TABLE public.students ADD COLUMN position integer;
DROP POLICY "Anyone can register" ON public.students;
CREATE POLICY "Anyone can register" ON public.students FOR INSERT TO public
  WITH CHECK (percent IS NULL AND review IS NULL AND override_date IS NULL AND approved = false AND position IS NULL);