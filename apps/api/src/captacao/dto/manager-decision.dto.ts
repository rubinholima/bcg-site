import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';
import { CAPTACAO_MANAGER_DECISIONS } from '../captacao.constants';

export class ManagerDecisionDto {
  /** Obrigatório no Try Out para vincular a decisão à versão revisada da ficha. */
  @IsOptional()
  @IsDateString()
  expectedUpdatedAt?: string;

  @IsIn([...CAPTACAO_MANAGER_DECISIONS].filter((d) => d !== 'pendente'))
  decision!: 'aprovado' | 'reprovado' | 'ajuste';

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  presentationDate?: string;
}
