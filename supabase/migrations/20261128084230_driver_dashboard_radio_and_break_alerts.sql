-- Driver dashboard (owner's notes, 2026-11-28):
--   * Radio buttons say where the driver is coming from: "10-8 from the yard",
--     "10-8 from first break", "10-8 from quick break", "10-8 from second
--     break" and "10-7 to the yard" at the end of the shift. Admins,
--     dispatchers and supervisors are all told.
--   * Starting and ending a break tells admins, dispatchers and supervisors.
--   * A 10-51 can carry several passenger names.

-- 1. Where the latest radio status came from ("from first break").
alter table public.shifts add column radio_note text check (length(radio_note) <= 60);

-- 2. Break names the drivers use: first, quick (the meal), second, ...
create or replace function private.break_label(p_kind public.break_kind, p_sequence smallint)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind = 'meal' then 'quick break'
    when p_sequence = 1 then 'first break'
    when p_sequence = 2 then 'second break'
    when p_sequence = 3 then 'third break'
    when p_sequence = 4 then 'fourth break'
    else 'break ' || p_sequence
  end
$$;
revoke execute on function private.break_label(public.break_kind, smallint) from public, anon;

-- 3. Break start and end notify the office. Shared by the phone and the
--    kiosk. A "10-8 from ... break" sends its own notice, so it sets
--    rolecall.quiet_break to skip the second one.
create or replace function private.do_start_break(p_employee uuid, p_kind public.break_kind)
returns public.breaks language plpgsql security definer set search_path = '' as $$
declare
  s public.shifts;
  b public.breaks;
  next_seq smallint;
  v_number text;
begin
  select * into s from public.shifts where employee_id = p_employee and status = 'active' for update;
  if s.id is null then
    raise exception 'Not clocked in' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.breaks where employee_id = p_employee and started_at is not null and ended_at is null) then
    raise exception 'A break is already in progress' using errcode = 'P0001';
  end if;
  select * into b from public.breaks
    where shift_id = s.id and kind = p_kind and started_at is null and status in ('planned', 'missed')
    order by sequence limit 1 for update;
  if b.id is null then
    select coalesce(max(sequence), 0) + 1 into next_seq from public.breaks where shift_id = s.id and kind = p_kind;
    insert into public.breaks (organization_id, shift_id, employee_id, kind, paid, sequence, planned_minutes)
    values (s.organization_id, s.id, p_employee, p_kind, p_kind = 'rest', next_seq,
            case when p_kind = 'rest'
                 then private.setting_int(s.organization_id, '{breaks,restMinutes}', 15)
                 else private.setting_int(s.organization_id, '{breaks,mealMinutes}', 30) end)
    returning * into b;
  end if;
  update public.breaks set started_at = now(), status = 'active' where id = b.id returning * into b;

  select v.number into v_number from public.vehicles v where v.id = s.vehicle_id;
  perform private.notify_roles(s.organization_id, '{admin,dispatcher,supervisor}', 'break_started',
    private.employee_name(p_employee) || ' started ' || private.break_label(b.kind, b.sequence),
    b.planned_minutes || ' minutes' || coalesce(' · Vehicle ' || v_number, ''), '/board', 'info', false);
  return b;
end $$;

create or replace function private.do_end_break(p_employee uuid)
returns public.breaks language plpgsql security definer set search_path = '' as $$
declare
  b public.breaks;
  v_number text;
  took int;
begin
  select * into b from public.breaks
    where employee_id = p_employee and started_at is not null and ended_at is null for update;
  if b.id is null then
    raise exception 'No break in progress' using errcode = 'P0001';
  end if;
  update public.breaks
    set ended_at = now(), status = case when status = 'overrun' then 'overrun'::public.break_status else 'completed' end
    where id = b.id returning * into b;

  if coalesce(current_setting('rolecall.quiet_break', true), '') <> 'on' then
    select v.number into v_number from public.shifts s join public.vehicles v on v.id = s.vehicle_id where s.id = b.shift_id;
    took := greatest(1, round(extract(epoch from (b.ended_at - b.started_at)) / 60));
    perform private.notify_roles(b.organization_id, '{admin,dispatcher,supervisor}', 'break_ended',
      private.employee_name(p_employee) || ' ended ' || private.break_label(b.kind, b.sequence),
      'Took ' || took || ' of ' || b.planned_minutes || ' minutes' || coalesce(' · Vehicle ' || v_number, ''),
      '/board', case when b.status = 'overrun' then 'warning' else 'info' end, false);
  end if;
  return b;
end $$;

-- 4. Radio status with where the driver is coming from. A "10-8 from ...
--    break" also ends that break if it is still running.
drop function public.set_radio_status(text);
create function public.set_radio_status(p_code text, p_context text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.shifts;
  rc public.radio_codes;
  v_number text;
  v_note text;
  v_ended boolean := false;
begin
  s := private.my_active_shift();
  if s.id is null then
    raise exception 'You are not clocked in' using errcode = 'P0001';
  end if;
  select * into rc from public.radio_codes
    where organization_id = s.organization_id and code = p_code and active and driver_selectable;
  if rc.id is null then
    raise exception 'Unknown radio code' using errcode = 'P0001';
  end if;

  v_note := case p_context
    when 'yard' then 'from the yard'
    when 'first_break' then 'from first break'
    when 'quick_break' then 'from quick break'
    when 'second_break' then 'from second break'
    when 'end_of_shift' then 'to the yard, end of shift'
  end;
  if p_context is not null and v_note is null then
    raise exception 'Unknown radio context' using errcode = 'P0001';
  end if;

  if p_context in ('first_break', 'quick_break', 'second_break')
     and exists (select 1 from public.breaks where employee_id = s.employee_id and started_at is not null and ended_at is null) then
    perform set_config('rolecall.quiet_break', 'on', true);
    perform private.do_end_break(s.employee_id);
    perform set_config('rolecall.quiet_break', 'off', true);
    v_ended := true;
  end if;

  perform set_config('rolecall.internal', 'on', true);
  update public.shifts set radio_status = rc.code, radio_status_at = now(), radio_note = v_note where id = s.id;
  if rc.sets_vehicle_status is not null and s.vehicle_id is not null then
    perform set_config('rolecall.actor', s.employee_id::text, true);
    perform set_config('rolecall.reason', 'Radio ' || rc.code, true);
    update public.vehicles set status = rc.sets_vehicle_status where id = s.vehicle_id;
  end if;
  select v.number into v_number from public.vehicles v where v.id = s.vehicle_id;
  if cardinality(rc.notify_roles) > 0 then
    perform private.notify_roles(s.organization_id, rc.notify_roles, 'radio_code',
      rc.code || ' ' || coalesce(v_note, rc.label) || ': ' || private.employee_name(s.employee_id),
      coalesce('Vehicle ' || v_number, 'No vehicle'), '/board',
      case when rc.is_alert then 'critical' else 'info' end, rc.is_alert);
  end if;
  return jsonb_build_object('code', rc.code, 'label', coalesce(v_note, rc.label),
    'vehicle_status', rc.sets_vehicle_status, 'ended_break', v_ended);
end $$;
revoke execute on function public.set_radio_status(text, text) from public, anon;
grant execute on function public.set_radio_status(text, text) to authenticated;

-- 5. 10-8 and 10-7 go to admins, dispatchers and supervisors. 10-7 now means
--    "back to the yard at the end of the shift", so it no longer puts the bus
--    in the shop; the end-of-shift report records the bus status.
update public.radio_codes set notify_roles = '{admin,dispatcher,supervisor}' where code in ('10-8', '10-7');
update public.radio_codes set label = 'To the Yard', sets_vehicle_status = null where code = '10-7';

-- 6. Several passengers on one 10-51.
alter table public.assist_requests drop constraint if exists assist_requests_passenger_name_check;
alter table public.assist_requests add constraint assist_requests_passenger_name_check
  check (length(passenger_name) between 1 and 500);
