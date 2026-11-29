-- Owner, 2026-11-28: the quick break is 10 minutes and regular breaks are
-- 15. A 10-minute break is paid work time under federal rules, so the quick
-- break is its own paid break kind; the 30-minute unpaid Nevada meal
-- (NRS 608.019) stays as a separate break on 8-hour shifts.
alter type public.break_kind add value if not exists 'quick';

-- Text comparisons: the new enum value can't be used as a literal in the
-- transaction that adds it.
create or replace function private.break_label(p_kind public.break_kind, p_sequence smallint)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind::text = 'quick' then 'quick break'
    when p_kind::text = 'meal' then 'meal break'
    when p_sequence = 1 then 'first break'
    when p_sequence = 2 then 'second break'
    when p_sequence = 3 then 'third break'
    when p_sequence = 4 then 'fourth break'
    else 'break ' || p_sequence
  end
$$;

-- Unplanned breaks get the right length and pay: rest 15, quick 10 (both
-- paid), meal 30 unpaid.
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
    values (s.organization_id, s.id, p_employee, p_kind, p_kind::text <> 'meal', next_seq,
            case p_kind::text
                 when 'rest' then private.setting_int(s.organization_id, '{breaks,restMinutes}', 15)
                 when 'quick' then private.setting_int(s.organization_id, '{breaks,quickMinutes}', 10)
                 else private.setting_int(s.organization_id, '{breaks,mealMinutes}', 30) end)
    returning * into b;
  end if;
  update public.breaks set started_at = now(), status = 'active' where id = b.id returning * into b;

  if coalesce(current_setting('rolecall.quiet_break', true), '') <> 'on' then
    select v.number into v_number from public.vehicles v where v.id = s.vehicle_id;
    perform private.notify_roles(s.organization_id, '{admin,dispatcher,supervisor}', 'break_started',
      private.employee_name(p_employee) || ' started ' || private.break_label(b.kind, b.sequence),
      b.planned_minutes || ' minutes' || coalesce(' · Vehicle ' || v_number, ''), '/board', 'info', false);
  end if;
  return b;
end $$;

-- 10-37 starts the quick break.
create or replace function public.set_radio_status(p_code text, p_context text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.shifts;
  rc public.radio_codes;
  v_number text;
  v_note text;
  v_ended boolean := false;
  v_started boolean := false;
  b public.breaks;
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
    when 'to_break' then 'going to break'
    when 'to_quick_break' then 'going to quick break'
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

  -- "10-39 going to break" / "10-37 going to quick break" start that break
  -- (unless one is already running). The radio notice covers it.
  if p_context in ('to_break', 'to_quick_break')
     and not exists (select 1 from public.breaks where employee_id = s.employee_id and started_at is not null and ended_at is null) then
    perform set_config('rolecall.quiet_break', 'on', true);
    b := private.do_start_break(s.employee_id, (case when p_context = 'to_quick_break' then 'quick' else 'rest' end)::public.break_kind);
    perform set_config('rolecall.quiet_break', 'off', true);
    v_note := 'going to ' || private.break_label(b.kind, b.sequence);
    v_started := true;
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
    'vehicle_status', rc.sets_vehicle_status, 'ended_break', v_ended, 'started_break', v_started);
end $$;

